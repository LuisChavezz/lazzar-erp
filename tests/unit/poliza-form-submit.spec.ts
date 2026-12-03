import { expect, test, type Page } from "@playwright/test";
import {
  addRow,
  ALL,
  countRequests,
  createDialog,
  dialogs,
  fillPolizaForm,
  menu,
  open,
  release,
  row,
  setMode,
  state,
  writes,
} from "./support/polizaListHarness";

/**
 * EC-1006: el candado del alta de una póliza y sus dos pasos sin respuesta,
 * crear el borrador y contabilizarlo, con la lista y el formulario reales.
 */

const CREATE = "post /finanzas/polizas/";
const POST = "post /finanzas/polizas/9/contabilizar/";

const draftButton = (page: Page) => createDialog(page).getByRole("button", { name: /Guardar borrador|Guardando/ });
const postButton = (page: Page) =>
  createDialog(page).getByRole("button", { name: /Guardar y contabilizar|Contabilizando/ });
const clearButton = (page: Page) => createDialog(page).getByRole("button", { name: "Limpiar", exact: true });
/** Con el botón: Escape desde un `<select>` no cierra un diálogo (EC-922). */
const closeDialog = (page: Page) =>
  createDialog(page).getByRole("button", { name: "Cerrar" }).last().click();
const recheck = (page: Page) =>
  createDialog(page).getByRole("button", { name: "Volver a consultar" });
const submitForm = (page: Page) =>
  createDialog(page)
    .locator("form")
    .evaluate((form: HTMLFormElement) => form.requestSubmit());

test.describe("candado del alta", () => {
  test("en un mismo instante solo gana el primer botón: no cambia a contabilizar ni se limpia", async ({ page }) => {
    await open(page, { mode: { create: "hold" } });
    await fillPolizaForm(page);
    await expect(postButton(page)).toBeEnabled();
    // Todo antes de que React vuelva a pintar.
    await createDialog(page).evaluate((dialog) => {
      const buttons = [...dialog.querySelectorAll("button")];
      const click = (text: string) => {
        const button = buttons.find((item) => item.textContent?.trim() === text);
        if (!button) throw new Error(`Sin botón «${text}»`);
        button.click();
      };
      click("Guardar borrador");
      dialog.querySelector("form")?.requestSubmit();
      click("Limpiar");
      click("Cerrar");
      // Al final: un Enter después regresaría la intención a "Borrador".
      click("Guardar y contabilizar");
    });
    await expect.poll(() => writes(page)).toEqual([CREATE]);
    await expect(createDialog(page)).toContainText("Guardando...");
    await expect(createDialog(page)).not.toContainText("Contabilizando...");
    await expect(createDialog(page).getByLabel("Cargo", { exact: true }).first()).toHaveValue("100");

    await release(page, "create");
    await expect(page.getByText("Borrador de póliza POL-000009 guardado")).toBeVisible();
    await expect(createDialog(page)).toHaveCount(0);
    await expect(row(page, "POL-000009")).toContainText("Borrador");
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("mientras crea y mientras contabiliza, el diálogo no se cierra", async ({ page }) => {
    await open(page, { mode: { create: "hold", post: "hold" } });
    await fillPolizaForm(page);
    await postButton(page).click();
    for (const [key, sent] of [
      ["create", [CREATE]],
      ["post", [CREATE, POST]],
    ] as const) {
      await expect.poll(() => writes(page)).toEqual([...sent]);
      await page.keyboard.press("Escape");
      await closeDialog(page);
      await expect(createDialog(page)).toBeVisible();
      await expect(draftButton(page)).toBeDisabled();
      await expect(clearButton(page)).toBeDisabled();
      await release(page, key);
    }
    await expect(page.getByText("Póliza POL-000009 registrada y contabilizada")).toBeVisible();
    await expect(createDialog(page)).toHaveCount(0);
    await expect(row(page, "POL-000009")).toContainText("Contabilizada");
    expect(await writes(page)).toEqual([CREATE, POST]);
  });

  test("un error de validación o un rechazo sueltan el candado", async ({ page }) => {
    await open(page, { mode: { create: "reject" } });
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("Selecciona la cuenta contable del movimiento");
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
    expect(await writes(page)).toEqual([]);

    await fillPolizaForm(page);
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("No se registró ninguna póliza.");
    await expect(draftButton(page)).toBeEnabled();
    expect(await countRequests(page, ALL)).toBe(1);
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
  });

  test("sin sucursal en el workspace no se envía nada", async ({ page }) => {
    await open(page, { withoutBranch: true });
    await fillPolizaForm(page);
    await expect(draftButton(page)).toBeDisabled();
    await submitForm(page);
    await expect(createDialog(page)).toBeVisible();
    expect(await writes(page)).toEqual([]);
  });
});

test.describe("el alta se quedó sin respuesta", () => {
  test("relee la lista completa; si el borrador está, dice que se guardó y no deja reenviarlo", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut", all: "hold" });
    await postButton(page).click();
    await expect(createDialog(page)).toContainText("la póliza pudo haberse guardado como borrador");
    await expect(createDialog(page)).toContainText("la lista completa de pólizas, sin filtros");
    await expect(createDialog(page)).not.toContainText("No se registró ninguna póliza");
    await expect.poll(() => countRequests(page, ALL)).toBe(2);
    // La relectura sigue en curso: ni reintentar ni cerrar.
    await expect(draftButton(page)).toBeDisabled();
    await expect(postButton(page)).toBeDisabled();
    await closeDialog(page);
    await expect(createDialog(page)).toBeVisible();

    await release(page, "all");
    await expect(createDialog(page)).toContainText("La póliza POL-000009 sí se guardó como borrador");
    await expect(createDialog(page)).not.toContainText("filtros de fecha");
    await expect(draftButton(page)).toBeDisabled();
    await expect(postButton(page)).toBeDisabled();
    await submitForm(page);
    await closeDialog(page);
    await expect(row(page, "POL-000009")).toContainText("Borrador");
    // Sin su id no se contabiliza, y el alta no se repite.
    expect(await writes(page)).toEqual([CREATE]);

    // Otro formulario es otra póliza.
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(createDialog(page)).not.toContainText("sí se guardó");
    await expect(createDialog(page).getByLabel("Cargo", { exact: true }).first()).toHaveValue("0.00");
  });

  test("con un filtro de fechas, el aviso dice que los filtros pueden ocultarla", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-15&fecha_fin=2026-11-30" });
    await expect(menu(page, "POL-000002")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut" });
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("La póliza POL-000009 sí se guardó como borrador");
    await expect(createDialog(page)).toContainText(
      "Los filtros del listado pueden ocultarla: quítalos para verla.",
    );
    await expect(draftButton(page)).toBeDisabled();
    // La tabla filtrada no la trae: por eso se buscó en la completa.
    await closeDialog(page);
    await expect(row(page, "POL-000009")).toHaveCount(0);
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("con solo el filtro de otro responsable, el aviso dice que los filtros pueden ocultarla", async ({ page }) => {
    // La sesión es del usuario 4: la póliza nueva no es de Beto Sol (5).
    await open(page, { search: "?usuario_creacion=5" });
    await expect(menu(page, "DIA-3")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut" });
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("La póliza POL-000009 sí se guardó como borrador");
    await expect(createDialog(page)).toContainText(
      "Los filtros del listado pueden ocultarla: quítalos para verla.",
    );
    await expect(draftButton(page)).toBeDisabled();
    await closeDialog(page);
    await expect(row(page, "POL-000009")).toHaveCount(0);
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("si la lista completa no la trae, dice que no se guardó y deja reenviarla", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "lost" });
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("no aparece en la lista completa de pólizas: no se guardó");
    await expect(draftButton(page)).toBeEnabled();
    await setMode(page, { create: "ok" });
    await draftButton(page).click();
    await expect(page.getByText("Borrador de póliza POL-000009 guardado")).toBeVisible();
    expect(await writes(page)).toEqual([CREATE, CREATE]);
  });

  test("si falla la relectura, cerrar y abrir otro formulario no quita el bloqueo", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut", all: "fail" });
    await draftButton(page).click();
    await expect(recheck(page)).toBeVisible();
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);

    await fillPolizaForm(page);
    await expect(recheck(page)).toBeVisible();
    await expect(draftButton(page)).toBeDisabled();
    await submitForm(page);
    expect(await writes(page)).toEqual([CREATE]);

    // La lista completa ya trae la POL-000009: el formulario nuevo dice que se guardó.
    await setMode(page, { all: "ok" });
    await recheck(page).click();
    await expect(recheck(page)).toHaveCount(0);
    await expect(createDialog(page)).toContainText("La póliza POL-000009 sí se guardó como borrador");
    await expect(draftButton(page)).toBeDisabled();
    await closeDialog(page);
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(draftButton(page)).toBeEnabled();
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("si falla la relectura, no se puede enviar por ninguna vía hasta «Volver a consultar»", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "cut", all: "fail" });
    await draftButton(page).click();
    await expect(recheck(page)).toBeVisible();
    await expect(createDialog(page)).toContainText("No se pudieron consultar las pólizas");
    await expect(draftButton(page)).toBeDisabled();
    await expect(postButton(page)).toBeDisabled();
    await submitForm(page);

    // Sigue fallando: sigue bloqueado.
    const before = await countRequests(page, ALL);
    await recheck(page).click();
    await expect.poll(() => countRequests(page, ALL)).toBeGreaterThan(before);
    await expect(recheck(page)).toBeEnabled();
    await expect(draftButton(page)).toBeDisabled();

    // El servidor sí la guardó: ya no se bloquea por la relectura, sino porque se guardó.
    await setMode(page, { all: "ok" });
    await recheck(page).click();
    await expect(recheck(page)).toHaveCount(0);
    await expect(createDialog(page)).toContainText("sí se guardó como borrador");
    await expect(draftButton(page)).toBeDisabled();
    expect(await writes(page)).toEqual([CREATE]);
  });

  /** Un borrador con la misma cabecera y los mismos movimientos que `fillPolizaForm`. */
  const twin = (id: number, usuario_creacion: number) => {
    const line = (lineId: number, values: Record<string, unknown>) => ({
      id: lineId, poliza: id, centro_costo: null, cargo: "0.00", abono: "0.00", referencia: null,
      observaciones: null, factura: null, factura_proveedor: null, pago: null, cobro: null,
      movimiento_bancario: null, cuenta_contable_codigo: "1105", cuenta_contable_nombre: "Clientes", ...values,
    });
    return {
      id, folio: `POL-0000${id}`, concepto: null, usuario_creacion, fecha: "2026-12-01",
      poliza_detalles: [
        line(id * 10 + 1, { cuenta_contable: 10, cargo: "100.00", orden: 1 }),
        line(id * 10 + 2, { cuenta_contable: 11, abono: "100.00", orden: 2 }),
      ],
    };
  };

  test("antes del alta lee los borradores del usuario: un borrador idéntico anterior no cuenta", async ({ page }) => {
    await open(page, { extra: [twin(7, 4)] });
    await expect(menu(page, "POL-00007")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { create: "lost" });
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("no aparece en la lista completa de pólizas: no se guardó");
    await expect(createDialog(page)).not.toContainText("sí se guardó");
    await expect(draftButton(page)).toBeEnabled();
    expect((await state(page)).baselines).toEqual(['{"ligero":1,"estatus":"Borrador","usuario_creacion":4}']);
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("una póliza idéntica que otro usuario da de alta en ese momento no cuenta", async ({ page }) => {
    await open(page);
    await expect(menu(page, "DIA-1")).toBeVisible();
    await fillPolizaForm(page);
    await setMode(page, { baseline: "hold", create: "lost" });
    await draftButton(page).click();
    await expect.poll(async () => (await state(page)).baselines.length).toBe(1);
    await addRow(page, twin(20, 5));
    await release(page, "baseline");
    await expect(createDialog(page)).toContainText("no aparece en la lista completa de pólizas: no se guardó");
    await expect(draftButton(page)).toBeEnabled();
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("un fallo pasajero al leer los borradores se reintenta una vez y el alta sigue", async ({ page }) => {
    await open(page, { mode: { baseline: "fail-once" } });
    await fillPolizaForm(page);
    await draftButton(page).click();
    await expect(page.getByText("Borrador de póliza POL-000009 guardado")).toBeVisible();
    expect((await state(page)).baselines).toHaveLength(2);
    expect(await writes(page)).toEqual([CREATE]);
  });

  test("si no se pueden leer los borradores ni al reintentar, no se envía nada", async ({ page }) => {
    await open(page, { mode: { baseline: "fail" } });
    await fillPolizaForm(page);
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("No se pudieron consultar tus borradores de póliza antes de guardar");
    await expect(draftButton(page)).toBeEnabled();
    expect((await state(page)).baselines).toHaveLength(2);
    expect(await writes(page)).toEqual([]);

    await setMode(page, { baseline: "ok" });
    await draftButton(page).click();
    await expect(page.getByText("Borrador de póliza POL-000009 guardado")).toBeVisible();
    expect(await writes(page)).toEqual([CREATE]);
  });
});

test.describe("línea base del alta", () => {
  test("si la lista de borradores no llega completa (una página), no se envía nada", async ({ page }) => {
    await open(page, { mode: { baseline: "paged" } });
    await fillPolizaForm(page);
    await draftButton(page).click();
    await expect(createDialog(page)).toContainText("No se pudieron consultar tus borradores de póliza antes de guardar");
    expect(await writes(page)).toEqual([]);
  });

  test("sin el id del usuario en la sesión no se guarda ni se leen borradores", async ({ page }) => {
    await open(page, { withoutUserId: true });
    await fillPolizaForm(page);
    await expect(draftButton(page)).toBeDisabled();
    await expect(postButton(page)).toBeDisabled();
    // Por el formulario (Enter) tampoco sale nada.
    await submitForm(page);
    await expect(page.getByText("No se pudo identificar tu usuario en la sesión")).toBeVisible();
    expect((await state(page)).baselines).toEqual([]);
    expect(await writes(page)).toEqual([]);
  });
});

test.describe("el alta se guardó y la contabilización no respondió", () => {
  test("dice que el borrador se guardó y que no se pudo confirmar; relee y no repite el alta", async ({ page }) => {
    await open(page, { mode: { post: "cut" } });
    await fillPolizaForm(page);
    await postButton(page).click();
    const notice = page.getByText("La póliza POL-000009 se guardó como Borrador");
    await expect(notice).toContainText("no se pudo confirmar si quedó contabilizada");
    await expect(page.getByText("NO se contabilizó")).toHaveCount(0);
    await expect(createDialog(page)).toHaveCount(0);
    // El servidor sí la contabilizó: lo dice la relectura.
    await expect(row(page, "POL-000009")).toContainText("Contabilizada");
    expect(await writes(page)).toEqual([CREATE, POST]);

    // Otra alta empieza en blanco.
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(createDialog(page).getByLabel("Cargo", { exact: true }).first()).toHaveValue("0.00");
  });

  test("un rechazo sí dice que NO se contabilizó, con su motivo", async ({ page }) => {
    await open(page, { mode: { post: "reject" } });
    await fillPolizaForm(page);
    await postButton(page).click();
    await expect(page.getByText("se guardó como Borrador, pero NO se contabilizó")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, "POL-000009")).toContainText("Borrador");
    expect(await writes(page)).toEqual([CREATE, POST]);
  });
});
