import { expect, test, type Page } from "@playwright/test";
import {
  errorOf,
  field,
  fillAll,
  onlyBody,
  openConfigList,
  openCreate,
  openEdit,
  refetchList,
  releaseHeld,
  setNet,
  storedRows,
  submit,
  writes,
} from "./support/configListHarness";

/**
 * EC-1174 (issues #745, #744 y #742): editar una moneda o una serie envía solo lo
 * que cambió el usuario, a la URL del registro que se abrió, y todo guardado
 * rechazado dice por qué sin perder lo escrito.
 */

const XTS = { id: 3, empresa: 1, codigo_iso: "XTS", nombre: "PRUEBA", simbolo: "$", decimales: 2, activo: true };
const XXX = { ...XTS, id: 4, codigo_iso: "XXX", nombre: "OTRA" };
const SERIE = {
  id_serie_folio: 9, tipo_documento: "FACTURA", serie: "F", folio_actual: 4, folio_inicial: 1, folio_final: 9999,
  prefijo: null, sufijo: "SUF", relleno_ceros: 4, separador: "-", incluir_anio: false, reiniciar_anual: false,
  ultimo_anio: 26, activo: true, empresa: 1, sucursal: 1,
};

const CATALOGS = {
  moneda: {
    list: "currencies", row: XTS, other: XXX, url: "/nucleo/monedas/XTS/", always: { codigo_iso: "XTS" },
    create: "Nueva Moneda", createValues: { codigo_iso: "ZZZ", nombre: "NUEVA" },
    mine: { nombre: "MIA" }, theirs: { simbolo: "€", activo: false }, theirField: "simbolo",
    padded: { nombre: " PRUEBA ", simbolo: " $" },
    errorField: "nombre", errors: { alta: "Error al crear la moneda", edición: "Error al actualizar la moneda" },
    saved: "Moneda actualizada correctamente",
    gone: "La moneda ya no existe o cambió de código. Actualiza la lista.",
  },
  serie: {
    list: "series", row: SERIE, other: { ...SERIE, id_serie_folio: 10, serie: "G" }, url: "/nucleo/series-folios/9/",
    always: {},
    create: "+ Nueva Serie", createValues: { tipo_documento: "PEDIDO", serie: "P" },
    mine: { serie: "H" }, theirs: { sufijo: "OTRO", activo: false }, theirField: "sufijo",
    padded: { tipo_documento: " FACTURA", sufijo: " SUF " },
    errorField: "serie",
    errors: { alta: "Error al registrar la serie y folio", edición: "Error al actualizar la serie y folio" },
    saved: "Serie y folio actualizados correctamente",
    gone: "La serie ya no existe. Actualiza la lista.",
  },
} as const;

/** Un rechazo HTTP o un corte de red. */
type WriteFailure = { status: number; data: unknown } | "network";
const failWrites = (page: Page, failure: WriteFailure | null) =>
  setNet(
    page,
    failure === "network"
      ? { status: 0 }
      : { status: failure?.status ?? 400, reject: failure?.data ?? null },
  );
/** Otra persona cambió las filas y la lista se relee. */
const refetchWith = async (page: Page, rows: Record<string, unknown>[]) => {
  await setNet(page, { rows });
  await refetchList(page);
};

const dialog = (page: Page) => page.getByRole("dialog");
// Por atributo y no por rol: con el diálogo abierto, Radix saca los avisos del árbol accesible.
const toast = (page: Page, text: string) => page.locator('[role="status"]').filter({ hasText: text });

for (const [name, catalog] of Object.entries(CATALOGS)) {
  const { list, row, other, url, always, mine, theirs, theirField } = catalog;
  const [[myField, myValue]] = Object.entries(mine);

  test.describe(name, () => {
    test("editar envía solo el campo que cambió y no toca otro registro", async ({ page }) => {
      await openConfigList(page, { list, rows: [row, other] });
      await openEdit(page);
      await fillAll(page, mine);
      await submit(page);
      await expect(dialog(page)).toHaveCount(0);
      expect(await writes(page)).toEqual([{ method: "PATCH", url, body: { ...always, ...mine } }]);
      expect(await storedRows(page)).toEqual([{ ...row, ...mine }, other]);
    });

    test("sin cambios no envía nada, avisa y cierra; los espacios guardados no cuentan", async ({ page }) => {
      await openConfigList(page, { list, rows: [row, { ...other, ...catalog.padded }] });
      for (const index of [0, 1]) {
        await openEdit(page, index);
        await submit(page);
        await expect(toast(page, "No hay cambios que guardar.")).toHaveCount(index + 1);
        await expect(dialog(page)).toHaveCount(0);
      }
      expect(await writes(page)).toEqual([]);
    });

    test("si la lista se relee con el formulario abierto, solo viaja lo propio", async ({ page }) => {
      await openConfigList(page, { list, rows: [row] });
      await openEdit(page);
      await fillAll(page, mine);
      await refetchWith(page, [{ ...row, ...theirs }]);
      await expect(page.locator("tbody")).toContainText("Inactivo");
      await expect(dialog(page)).toBeVisible();
      await expect(field(page, myField)).toHaveValue(myValue);
      await submit(page);
      await expect(dialog(page)).toHaveCount(0);
      expect(await onlyBody(page)).toEqual({ ...always, ...mine });
      expect(await storedRows(page)).toEqual([{ ...row, ...theirs, ...mine }]);
    });

    test("releer antes de escribir no cambia lo que se ve ni la base", async ({ page }) => {
      await openConfigList(page, { list, rows: [row] });
      await openEdit(page);
      const opened = await field(page, theirField).inputValue();
      await refetchWith(page, [{ ...row, ...theirs }]);
      await expect(page.locator("tbody")).toContainText("Inactivo");
      await expect(field(page, theirField)).toHaveValue(opened);
      await submit(page);
      await expect(toast(page, "No hay cambios que guardar.")).toBeVisible();
      expect(await writes(page)).toEqual([]);
    });

    test("al reabrir con la lista sin responder muestra lo guardado", async ({ page }) => {
      await openConfigList(page, { list, rows: [row] });
      await openEdit(page);
      await fillAll(page, mine);
      await setNet(page, { holdList: true });
      await submit(page);
      await expect(dialog(page)).toHaveCount(0);
      await openEdit(page);
      await expect(field(page, myField)).toHaveValue(myValue);
    });

    for (const second of ["la edición de otro registro", "un alta"] as const) {
      test(`un guardado que termina tarde no cierra ${second}`, async ({ page }) => {
        await openConfigList(page, { list, rows: [row, other] });
        await openEdit(page);
        await fillAll(page, mine);
        await setNet(page, { hold: true });
        await submit(page);
        await expect.poll(async () => (await writes(page)).length).toBe(1);
        await page.getByRole("button", { name: "Cerrar", exact: true }).click();
        await expect(dialog(page)).toHaveCount(0);

        const isCreate = second === "un alta";
        await (isCreate ? openCreate(page, catalog.create) : openEdit(page, 1));
        const typed: Record<string, string> = isCreate ? catalog.createValues : { [myField]: "BORRADOR" };
        await fillAll(page, typed);
        await setNet(page, { hold: false });
        await releaseHeld(page);

        // El primero sí se guardó: avisa y llega a la lista.
        await expect(toast(page, catalog.saved)).toBeVisible();
        await expect(page.locator("tbody tr").first()).toContainText(myValue);
        await expect(dialog(page)).toHaveCount(1);
        await expect(dialog(page)).toHaveAttribute("data-state", "open");
        for (const [key, value] of Object.entries(typed)) await expect(field(page, key)).toHaveValue(value);

        // Y el segundo cierra su propio diálogo al guardar.
        await submit(page);
        await expect(dialog(page)).toHaveCount(0);
        expect(await writes(page)).toHaveLength(2);
      });
    }

    for (const mode of ["alta", "edición"] as const) {
      const REASON = "Los datos ya existen.";
      const general = catalog.errors[mode];
      const cases: [string, WriteFailure, string, string?][] = [
        ["400 de un campo", { status: 400, data: { [catalog.errorField]: ["Valor rechazado."] } }, general, "Valor rechazado."],
        ["400 non_field_errors", { status: 400, data: { non_field_errors: [REASON] } }, REASON],
        ["400 de un campo que no se muestra", { status: 400, data: { empresa: ["No tienes una empresa activa."] } }, "No tienes una empresa activa."],
        ["403 con motivo", { status: 403, data: { detail: "Sin permiso." } }, "Sin permiso."],
        ["404", { status: 404, data: { detail: "No match." } }, mode === "alta" ? general : catalog.gone],
        ["409 con motivo", { status: 409, data: { detail: REASON } }, REASON],
        ["500", { status: 500, data: "<html>Error</html>" }, general],
        ["falla de red", "network", general],
      ];
      test(`${mode}: todo rechazo avisa y conserva lo escrito`, async ({ page }) => {
        const unhandled: string[] = [];
        page.on("pageerror", (error) => unhandled.push(error.message));
        for (const [label, failure, message, fieldMessage] of cases) {
          await test.step(label, async () => {
            await openConfigList(page, { list, rows: [row] });
            await (mode === "alta" ? openCreate(page, catalog.create) : openEdit(page));
            const typed: Record<string, string> = mode === "alta" ? catalog.createValues : mine;
            await fillAll(page, typed);
            await failWrites(page, failure);
            await submit(page);
            await expect(toast(page, message)).toBeVisible();
            await expect(errorOf(page, catalog.errorField)).toHaveText(fieldMessage ? [fieldMessage] : []);
            await expect(dialog(page)).toBeVisible();
            for (const [key, value] of Object.entries(typed)) await expect(field(page, key)).toHaveValue(value);
            // Reintentar sin más cambios guarda.
            await failWrites(page, null);
            await submit(page);
            await expect(dialog(page)).toHaveCount(0);
            expect(await writes(page)).toHaveLength(2);
          });
        }
        expect(unhandled).toEqual([]);
      });
    }
  });
}

test("moneda: el código es de solo lectura al editar y se captura en el alta", async ({ page }) => {
  await openConfigList(page, { list: "currencies", rows: [XTS] });
  const why = page.getByText("no se puede cambiar.");
  await openEdit(page);
  await expect(field(page, "codigo_iso")).toHaveValue("XTS");
  await expect(field(page, "codigo_iso")).toBeDisabled();
  await expect(field(page, "codigo_iso")).toHaveAttribute("readonly", "");
  await expect(why).toBeVisible();
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await openCreate(page, "Nueva Moneda");
  await expect(field(page, "codigo_iso")).toHaveValue("");
  await expect(field(page, "codigo_iso")).toBeEditable();
  await expect(why).toHaveCount(0);
});

test("serie: vaciar un opcional viaja como vacío; el que estaba en null no viaja", async ({ page }) => {
  await openConfigList(page, { list: "series", rows: [SERIE] });
  await openEdit(page);
  await expect(field(page, "prefijo")).toHaveValue("");
  await fillAll(page, { sufijo: "", folio_final: "" });
  await submit(page);
  expect(await onlyBody(page)).toEqual({ sufijo: "", folio_inicial: 1, folio_final: null });
  expect(await storedRows(page)).toMatchObject([{ prefijo: null, sufijo: "", folio_final: null }]);
});

test("serie: los dos extremos del rango viajan juntos si cambia uno, y ninguno si no", async ({ page }) => {
  for (const [typed, body] of [
    [{ folio_inicial: "5" }, { folio_inicial: 5, folio_final: 9999 }],
    [{ folio_final: "50" }, { folio_inicial: 1, folio_final: 50 }],
    [{ folio_final: "" }, { folio_inicial: 1, folio_final: null }],
    [{ relleno_ceros: "6" }, { relleno_ceros: 6 }],
  ] as [Record<string, string>, Record<string, unknown>][]) {
    await openConfigList(page, { list: "series", rows: [SERIE] });
    await openEdit(page);
    await fillAll(page, typed);
    await submit(page);
    expect(await onlyBody(page)).toEqual(body);
  }
});
