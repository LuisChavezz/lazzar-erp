import { expect, test, type Page } from "@playwright/test";
import {
  errorOf,
  expectBlocked,
  field,
  fillAll,
  onlyBody,
  openConfigList,
  openCreate,
  openEdit,
  releaseHeld,
  storedRows,
  submit,
  type ConfigListSetup,
} from "./support/configListHarness";

/**
 * EC-1170 (issues #734 y #719): campos opcionales, rango de folios, `{anio}` y
 * sucursal del formulario de series, montado con su lista real.
 */

const SERIE = {
  id_serie_folio: 9, tipo_documento: "FACTURA", serie: "F", folio_actual: 4, folio_inicial: 5, folio_final: 100,
  prefijo: null, sufijo: null, relleno_ceros: 4, separador: "-", incluir_anio: false, reiniciar_anual: false,
  ultimo_anio: null, activo: true, empresa: 1, sucursal: 1,
};
const RANGE_ERROR = "El folio final debe ser mayor o igual al folio inicial";

const edit = async (page: Page, serie: Partial<Record<keyof typeof SERIE, unknown>> = {}, setup: Partial<ConfigListSetup> = {}) => {
  await openConfigList(page, { list: "series", rows: [{ ...SERIE, ...serie }], ...setup });
  await openEdit(page);
};
const create = async (page: Page, setup: Partial<ConfigListSetup> = {}) => {
  await openConfigList(page, { list: "series", ...setup });
  await openCreate(page, "+ Nueva Serie");
  await fillAll(page, { tipo_documento: "PEDIDO", serie: "P" });
};

test.describe("campos opcionales y rango", () => {
  test("alta: abre con «-», 1 y 9999, y se guarda sin prefijo ni sufijo", async ({ page }) => {
    await create(page);
    await expect(field(page, "separador")).toHaveValue("-");
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({
      separador: "-", prefijo: "", sufijo: "", folio_inicial: 1, folio_final: 9999,
    });
  });

  test("alta: rango vaciado y opcionales con solo espacios", async ({ page }) => {
    await create(page);
    await fillAll(page, { folio_inicial: "", folio_final: "", prefijo: "  ", sufijo: " " });
    await expect(field(page, "folio_final")).toHaveAttribute("placeholder", "Sin límite");
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({ prefijo: "", sufijo: "", folio_inicial: null, folio_final: null });
  });

  for (const [folio_inicial, folio_final] of [[null, null], [0, 99999], [0, null], [null, 50]]) {
    test(`edición: ${folio_inicial} a ${folio_final} se conserva al cambiar otro campo`, async ({ page }) => {
      await edit(page, { folio_inicial, folio_final });
      await field(page, "serie").fill("G");
      await submit(page);
      // Lo que no se tocó no viaja y se queda como estaba, también los `null` (EC-1174).
      expect(await onlyBody(page)).toEqual({ serie: "G" });
      expect(await storedRows(page)).toMatchObject([{ folio_inicial, folio_final, prefijo: null, sufijo: null }]);
    });
  }

  test("edición: vaciar el rango manda null y escribir 0 manda 0", async ({ page }) => {
    await edit(page);
    await field(page, "folio_inicial").fill("");
    await expect(field(page, "folio_inicial")).toHaveValue("");
    await field(page, "folio_inicial").fill("0");
    await expect(field(page, "folio_inicial")).toHaveValue("0");
    await field(page, "folio_final").fill("");
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({ folio_inicial: 0, folio_final: null });
  });

  test("un folio final de 0 o un inicial negativo se detienen en su campo", async ({ page }) => {
    await edit(page);
    await fillAll(page, { folio_inicial: "-1", folio_final: "0" });
    await expectBlocked(page, {
      folio_inicial: "El folio inicial no puede ser negativo",
      folio_final: "El folio final debe ser al menos 1",
    });
  });
});

test.describe("regla cruzada", () => {
  test("se marca al salir del campo y sigue al folio inicial en ambos sentidos", async ({ page }) => {
    await edit(page);
    await field(page, "folio_final").fill("3");
    await field(page, "folio_final").blur();
    await expect(errorOf(page, "folio_final")).toHaveText(RANGE_ERROR);
    // Vacío o 0 cuentan como 1: el rango vuelve a ser válido.
    await field(page, "folio_inicial").fill("");
    await expect(errorOf(page, "folio_final")).toHaveCount(0);
    await field(page, "folio_inicial").fill("7");
    await expect(errorOf(page, "folio_final")).toHaveText(RANGE_ERROR);
    await field(page, "folio_inicial").fill("0");
    await expect(errorOf(page, "folio_final")).toHaveCount(0);
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({ folio_inicial: 0, folio_final: 3 });
  });

  test("tras enviar, vaciar el folio final quita el error y se guarda sin límite", async ({ page }) => {
    await edit(page);
    await field(page, "folio_final").fill("4");
    await expectBlocked(page, { folio_final: RANGE_ERROR });
    await field(page, "folio_final").fill("");
    await field(page, "folio_final").blur();
    await expect(errorOf(page, "folio_final")).toHaveCount(0);
    await field(page, "folio_inicial").fill("500");
    await expect(errorOf(page, "folio_final")).toHaveCount(0);
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({ folio_inicial: 500, folio_final: null });
  });

  test("mover el inicial no cambia el error propio de un final de 0", async ({ page }) => {
    await edit(page);
    await field(page, "folio_final").fill("0");
    await expectBlocked(page, { folio_final: "El folio final debe ser al menos 1" });
    await field(page, "folio_inicial").fill("2");
    await expect(errorOf(page, "folio_final")).toHaveText("El folio final debe ser al menos 1");
  });
});

test.describe("{anio}", () => {
  for (const name of ["prefijo", "sufijo"]) {
    test(`${name}: escrito en minúsculas o mayúsculas queda {anio}; el resto, en mayúsculas`, async ({ page }) => {
      await create(page);
      for (const typed of ["op{anio}x", "OP{ANIO}X", "op{Anio}x"]) {
        await field(page, name).fill("");
        await field(page, name).pressSequentially(typed);
        await expect(field(page, name)).toHaveValue("OP{anio}X");
      }
      // Sin la clase `uppercase`, lo que se ve es el valor.
      await expect(field(page, name)).not.toHaveClass(/(^|\s)uppercase(\s|$)/);
      await submit(page);
      expect(await onlyBody(page)).toMatchObject({ [name]: "OP{anio}X" });
    });

    test(`${name}: editar a la mitad conserva el marcador y el cursor`, async ({ page }) => {
      await edit(page, { [name]: "AB{anio}" });
      const input = field(page, name);
      await input.evaluate((element: HTMLInputElement) => {
        element.focus();
        element.setSelectionRange(1, 1);
      });
      await page.keyboard.type("xy");
      await expect(input).toHaveValue("AXYB{anio}");
      expect(await input.evaluate((element: HTMLInputElement) => element.selectionStart)).toBe(3);
      await submit(page);
      expect(await onlyBody(page)).toMatchObject({ [name]: "AXYB{anio}" });
    });
  }
});

test.describe("sucursal: la que se ve es la que se envía", () => {
  const branch = (page: Page) => field(page, "sucursal");
  const expectShown = (page: Page, text: string) =>
    expect
      .poll(() => branch(page).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.text ?? "(en blanco)"))
      .toBe(text);
  const expectSent = async (page: Page, sucursal: number) => {
    await submit(page);
    expect(await onlyBody(page)).toMatchObject({ sucursal });
  };
  /** En la edición la sucursal que no se cambió no viaja: se queda la guardada (EC-1174). */
  const expectKept = async (page: Page, sucursal: number) => {
    await field(page, "serie").fill("H");
    await submit(page);
    expect(await onlyBody(page)).toEqual({ serie: "H" });
    expect(await storedRows(page)).toMatchObject([{ sucursal }]);
  };

  for (const [label, setup, sucursal, shown] of [
    ["la lista la trae", {}, 1, "S1 - Sucursal 1"],
    ["la lista no la trae", {}, 9, "Sucursal #9 (no disponible)"],
    ["la carga falla", { mode: "fail" }, 9, "Sucursal #9"],
    ["la lista sigue cargando", { mode: "hold" }, 9, "Sucursal #9"],
  ] as const) {
    test(`edición: ${label}`, async ({ page }) => {
      await edit(page, { sucursal }, setup);
      await expectShown(page, shown);
      await expectKept(page, sucursal);
    });
  }

  for (const [sucursal, shown] of [[1, "S1 - Sucursal 1"], [9, "Sucursal #9 (no disponible)"]] as const) {
    test(`edición: la lista llega tarde y ${sucursal === 1 ? "la trae" : "no la trae"}`, async ({ page }) => {
      await edit(page, { sucursal }, { mode: "hold" });
      await field(page, "serie").fill("G");
      await expectShown(page, `Sucursal #${sucursal}`);
      await releaseHeld(page);
      await expectShown(page, shown);
      await expectKept(page, sucursal);
    });
  }

  test("edición: se puede elegir otra y volver a la no disponible", async ({ page }) => {
    await edit(page, { sucursal: 9 });
    await branch(page).selectOption("2");
    await expectShown(page, "S2 - Sucursal 2");
    await branch(page).selectOption("9");
    await expectShown(page, "Sucursal #9 (no disponible)");
    await branch(page).selectOption("1");
    await expectSent(page, 1);
  });

  test("alta: preselecciona la del workspace, también si la lista llega tarde", async ({ page }) => {
    await create(page, { mode: "hold" });
    await releaseHeld(page);
    await expectShown(page, "S2 - Sucursal 2");
    await expect(field(page, "serie")).toHaveValue("P");
    await expectSent(page, 2);
  });

  for (const [label, setup] of [
    ["la del workspace no está en la lista", { workspace: 9 }],
    ["sin sucursal en el workspace", { workspace: null }],
  ] as const) {
    test(`alta: ${label}, hay que elegir`, async ({ page }) => {
      await create(page, setup);
      await expectShown(page, "Seleccionar...");
      await expectBlocked(page, { sucursal: "La sucursal es requerida" });
      await branch(page).selectOption("1");
      await expectSent(page, 1);
    });
  }

  test("alta: la carga falla, no se guarda", async ({ page }) => {
    await create(page, { mode: "fail" });
    await expectShown(page, "No se pudo cargar el catálogo de sucursales");
    await expectBlocked(page, { sucursal: "La sucursal es requerida" });
  });
});

test("columna «Rango»: nunca un lado vacío ni «null»", async ({ page }) => {
  const rows = [[1, 99999], [0, 99999], [null, null], [null, 50], [7, null]].map(
    ([folio_inicial, folio_final], index) => ({ ...SERIE, id_serie_folio: index + 1, folio_inicial, folio_final }),
  );
  await openConfigList(page, { list: "series", rows });
  await expect(page.locator("tbody tr")).toHaveCount(rows.length);
  await expect(page.locator("tbody td:nth-child(3)")).toHaveText([
    "1 - 99999",
    "0 - 99999",
    "1 - Sin límite",
    "1 - 50",
    "7 - Sin límite",
  ]);
});
