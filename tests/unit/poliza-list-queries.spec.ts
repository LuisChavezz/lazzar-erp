import { expect, test, type Page } from "@playwright/test";
import {
  ALL,
  cachedRows,
  changeUrl,
  chooseAction,
  countRequests,
  dialogs,
  forgetRequests,
  headerFilterSource,
  invalidate,
  menu,
  open,
  release,
  row,
  setMode,
  state,
  tableBody,
  writes,
} from "./support/polizaListHarness";

/**
 * EC-1006: las consultas, el bloqueo de filas, la exportación y las acciones con
 * un filtro del listado de pólizas, con la lista real. EC-1023: el responsable
 * se filtra en el servidor desde la barra (`?usuario_creacion=`).
 */

const DRAFT = "DIA-1";
const POSTED = "POL-000002";
const CANCELLED = "DIA-3";
const FROM_15 = '{"fecha_inicio":"2026-11-15"}';
const FROM_1 = '{"fecha_inicio":"2026-11-01"}';
const BETO = '{"usuario_creacion":5}';

const from = (page: Page) => page.getByLabel("Fecha desde");
const to = (page: Page) => page.getByLabel("Hasta");
const responsable = (page: Page) => page.getByLabel("Responsable", { exact: true });
const search = (page: Page) => page.getByPlaceholder(/^Buscar póliza/);
const refreshButton = (page: Page) => page.getByRole("button", { name: "Actualizar datos" });
const csv = (page: Page) => page.getByRole("button", { name: "Exportar pólizas a Excel" });
const pdf = (page: Page) => page.getByRole("button", { name: "Exportar pólizas a PDF" });
const setDate = async (page: Page, field: "from" | "to", value: string) => {
  const input = field === "from" ? from(page) : to(page);
  await input.fill(value);
  await input.blur();
};
/** Pólizas de más para llenar dos páginas; las de abajo son las últimas. */
const manyRows = Array.from({ length: 30 }, (_, i) => ({
  id: 100 + i,
  total_cargos: `${1000 + i}.00`,
  concepto: "Nómina",
}));

test.describe("consultas", () => {
  test("sin filtros sale una sola petición, sin parámetros", async ({ page }) => {
    await open(page);
    await expect(menu(page, DRAFT)).toBeVisible();
    expect((await state(page)).requests).toEqual([ALL]);

    // Otros módulos invalidan `["polizas"]`: alcanza a la lista.
    await forgetRequests(page);
    await invalidate(page, "polizas");
    expect((await state(page)).requests).toEqual([ALL]);
  });

  test("la barra tiene las fechas y el responsable, que van a la URL y al servidor", async ({ page }) => {
    await open(page);
    await expect(menu(page, DRAFT)).toBeVisible();
    // El responsable y el tamaño de página.
    await expect(page.locator("select:visible")).toHaveCount(2);
    await setDate(page, "from", "2026-11-15");
    await expect(menu(page, DRAFT)).toHaveCount(0);
    await expect(menu(page, POSTED)).toBeVisible();
    expect(new URL(page.url()).search).toBe("?fecha_inicio=2026-11-15");
    await setDate(page, "to", "2026-11-30");
    await expect
      .poll(() => countRequests(page, '{"fecha_inicio":"2026-11-15","fecha_fin":"2026-11-30"}'))
      .toBe(1);

    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(menu(page, DRAFT)).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    // La completa sigue en caché: no se vuelve a pedir.
    expect(await countRequests(page, ALL)).toBe(1);
  });

  test("el responsable viaja como `usuario_creacion`; otro parámetro de la URL, nunca", async ({ page }) => {
    await open(page, {
      search: "?usuario_creacion=4&cliente=2&estatus=Borrador&fecha_inicio=2026-11-15",
    });
    await expect(menu(page, POSTED)).toBeVisible();
    expect((await state(page)).requests).toEqual(
      ['{"fecha_inicio":"2026-11-15","usuario_creacion":4}', ALL].sort(),
    );
  });

  test("el responsable se elige en la barra, con opciones de la lista completa, y se limpia", async ({ page }) => {
    await open(page);
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect(responsable(page).locator("option")).toHaveText([
      "Todos los responsables",
      "Ana Ruiz",
      "Beto Sol",
    ]);
    await responsable(page).selectOption("5");
    await expect(menu(page, DRAFT)).toHaveCount(0);
    await expect(menu(page, CANCELLED)).toBeVisible();
    expect(new URL(page.url()).search).toBe("?usuario_creacion=5");
    expect((await state(page)).requests).toEqual([BETO, ALL].sort());
    // Con el filtro puesto, las opciones siguen siendo las de la lista completa.
    await expect(responsable(page).locator("option")).toHaveText([
      "Todos los responsables",
      "Ana Ruiz",
      "Beto Sol",
    ]);

    await responsable(page).selectOption("");
    await expect(menu(page, DRAFT)).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
  });

  test("si la lista completa falla, el responsable lo dice y conserva el de la URL", async ({ page }) => {
    await open(page, { search: "?usuario_creacion=5", mode: { all: "fail" } });
    await expect(menu(page, CANCELLED)).toBeVisible();
    await expect(responsable(page)).toHaveAccessibleDescription(/No se pudieron cargar las opciones/);
    await expect(responsable(page)).toHaveValue("5");
    await expect(responsable(page).locator("option")).toHaveText(["Todos los responsables", "Usuario #5"]);
  });

  test("cambiar de responsable vuelve a la página 1", async ({ page }) => {
    await open(page, { extra: manyRows });
    await expect(menu(page, DRAFT)).toBeVisible();
    await page.getByRole("button", { name: /siguiente/i }).click();
    await expect(menu(page, DRAFT)).toHaveCount(0);
    await responsable(page).selectOption("4");
    await expect(menu(page, DRAFT)).toBeVisible();
  });

  test("un rango invertido no se aplica y se dice por qué", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-15" });
    await expect(menu(page, POSTED)).toBeVisible();
    await setDate(page, "to", "2026-11-01");
    await expect(page.getByText("El cambio no se aplicó.")).toBeVisible();
    expect(new URL(page.url()).search).toBe("?fecha_inicio=2026-11-15");
    expect((await state(page)).requests).toEqual([FROM_15, ALL].sort());
  });

  test("un 400 muestra el motivo del campo y no se reintenta", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-15", mode: { "2026-11-15": "reject" } });
    await expect(page.getByText("No puede ser anterior a fecha_inicio.")).toBeVisible();
    await expect(csv(page)).toBeDisabled();
    expect((await state(page)).requests).toEqual([FROM_15, ALL].sort());
  });

  test("Reintentar solo repite lo que nunca cargó", async ({ page }) => {
    for (const all of ["ok", "fail"] as const) {
      await open(page, { search: "?fecha_inicio=2026-11-15", mode: { "2026-11-15": "fail", all } });
      await expect(page.getByText("Error al cargar las pólizas")).toBeVisible();
      await setMode(page, { "2026-11-15": "ok", all: "ok" });
      await forgetRequests(page);
      await page.getByRole("button", { name: "Reintentar" }).click();
      await expect(menu(page, POSTED)).toBeVisible();
      expect((await state(page)).requests).toEqual(all === "ok" ? [FROM_15] : [FROM_15, ALL].sort());
    }
  });

  test("Actualizar datos relee las dos y muestra progreso hasta que terminan", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-15" });
    await expect(menu(page, POSTED)).toBeVisible();
    await expect(refreshButton(page)).toBeEnabled();
    await setMode(page, { all: "hold" });
    await forgetRequests(page);
    await refreshButton(page).click();
    await expect.poll(async () => (await state(page)).requests).toEqual([FROM_15, ALL].sort());
    await page.waitForTimeout(300);
    await expect(refreshButton(page)).toBeDisabled();
    await release(page, "all");
    await expect(refreshButton(page)).toBeEnabled();
  });

  test("si una actualización falla, quedan las filas y se pueden exportar", async ({ page }) => {
    await open(page);
    await expect(menu(page, DRAFT)).toBeVisible();
    await setMode(page, { all: "fail" });
    await invalidate(page, "polizas");
    await expect(page.getByText("Mostrando datos anteriores")).toBeVisible();
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect(csv(page)).toBeEnabled();
  });
});

test.describe("opciones de los filtros con un filtro de fechas", () => {
  test("mientras la lista completa no carga, el encabezado usa las filas en pantalla y el responsable espera", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-15", mode: { all: "hold" } });
    await expect(menu(page, POSTED)).toBeVisible();
    await expect.poll(() => headerFilterSource(page)).toEqual({ rows: [2] });
    await expect(responsable(page)).toBeDisabled();
    await release(page, "all");
    // Ya con la completa: también quien no está en el filtro.
    await expect.poll(() => headerFilterSource(page)).toEqual({ rows: [1, 2, 3] });
    await expect(responsable(page)).toBeEnabled();
  });

  test("si la lista completa falla, el encabezado usa las filas en pantalla", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-15", mode: { all: "fail" } });
    await expect(menu(page, POSTED)).toBeVisible();
    await expect.poll(() => headerFilterSource(page)).toEqual({ rows: [2] });
  });
});

test.describe("mientras carga otro filtro", () => {
  test("solo se bloquean las filas y la exportación: la barra y el alta siguen disponibles", async ({ page }) => {
    await open(page);
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await setMode(page, { "2026-11-15": "hold" });
    await setDate(page, "from", "2026-11-15");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await expect(tableBody(page)).toHaveAttribute("aria-busy", "true");
    await expect(refreshButton(page)).toBeEnabled();
    await expect(csv(page)).toBeDisabled();
    await expect(pdf(page)).toBeDisabled();
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(page.getByRole("dialog", { name: /Nueva Póliza/ })).toBeVisible();

    await release(page, "2026-11-15");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
  });

  for (const action of ["Ver detalle", "Contabilizar", "Cancelar póliza", "Eliminar borrador"]) {
    test(`un menú ya abierto tampoco deja «${action}»`, async ({ page }) => {
      await open(page);
      await menu(page, DRAFT).click();
      await setMode(page, { "2026-11-15": "hold" });
      await changeUrl(page, "?fecha_inicio=2026-11-15");
      await expect(tableBody(page)).toHaveAttribute("inert");
      await page.getByRole("menuitem", { name: action }).click();
      await expect(page.getByText("Espera a que termine de cargar el filtro.")).toBeVisible();
      await expect(dialogs(page)).toHaveCount(0);
      expect((await state(page)).details).toEqual([]);
    });
  }

  test("un diálogo sigue abierto aunque el filtro nuevo no traiga la póliza, o falle", async ({ page }) => {
    for (const mode of ["ok", "fail"] as const) {
      await open(page);
      await chooseAction(page, DRAFT, "Cancelar póliza");
      await dialogs(page).getByRole("textbox").fill("Se duplicó");
      await setMode(page, { "2026-11-15": mode });
      await changeUrl(page, "?fecha_inicio=2026-11-15");
      await expect(menu(page, DRAFT)).toHaveCount(0);
      await expect(dialogs(page).getByRole("textbox")).toHaveValue("Se duplicó");
      await expect(dialogs(page)).toContainText(DRAFT);
    }
  });
});

test.describe("búsqueda y exportación", () => {
  test("la búsqueda encuentra lo que está oculto", async ({ page }) => {
    await open(page, {
      extra: [
        { id: 4, origen_tipo: "Pago", origen_id: 8, origen_folio: "SPEI-77", sucursal: 7 },
        { id: 5, total_cargos: "0.00", total_abonos: "0.00", poliza_detalles: [] },
      ],
    });
    await expect(menu(page, "DIA-5")).toBeVisible();
    const found = [
      ["Pago SPEI-77", "DIA-4"],
      ["Sucursal #7", "DIA-4"],
      ["Sin importes", "DIA-5"],
      ["Beto Sol", CANCELLED],
      ["Contabilizada", POSTED],
    ];
    for (const [term, folio] of found) {
      await search(page).fill(term);
      await expect(page.locator("tbody tr"), term).toHaveCount(1);
      await expect(menu(page, folio), term).toHaveCount(1);
    }
    // El nombre de la sucursal llega aparte, después de las pólizas.
    await search(page).fill("MATRIZ");
    await expect(page.locator("tbody tr")).toHaveCount(4);
    await expect(menu(page, DRAFT)).toHaveCount(1);
  });

  test("la búsqueda por sucursal funciona aunque llegue después de las pólizas", async ({ page }) => {
    await open(page, { mode: { branches: "hold" } });
    await expect(menu(page, DRAFT)).toBeVisible();
    await search(page).fill("Sucursal #1");
    await expect(page.locator("tbody tr")).toHaveCount(3);
    await release(page, "branches");
    await search(page).fill("MATRIZ");
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(3);
  });

  test("exporta todas las filas filtradas y ordenadas, sin paginar", async ({ page }) => {
    await open(page, { extra: manyRows });
    await expect(menu(page, DRAFT)).toBeVisible();
    await search(page).fill("Nómina");
    await expect(menu(page, DRAFT)).toHaveCount(0);
    // Solo se ve una página de las 30.
    await expect(page.locator("tbody tr")).toHaveCount(20);
    await page.locator("th").getByText("Cargos", { exact: true }).click();

    await csv(page).click();
    await expect.poll(async () => (await state(page)).exports.length).toBe(1);
    const { name, text } = (await state(page)).exports[0];
    expect(name).toMatch(/^polizas.*\.csv$/);
    const lines = text.split("\n");
    expect(lines[0]).toContain("Fecha,Tipo de origen,Origen,Estatus,Póliza,Cuadre,Tipo,Concepto");
    expect(lines[1]).toContain(",MATRIZ,");
    const totals = lines.slice(1).map((line) => Number(line.split(",").at(-2)));
    expect(totals).toHaveLength(30);
    const ascending = totals[0] < totals[1];
    expect(totals).toEqual([...totals].sort((a, b) => (ascending ? a - b : b - a)));

    await pdf(page).click();
    await expect
      .poll(async () => (await state(page)).pdfs)
      .toEqual([{ brand: "ERP LAZZAR · Finanzas", title: "Pólizas contables", rows: 30 }]);
  });

  test("con la URL ya en otro filtro, el clic se rechaza en lugar de exportar lo anterior", async ({ page }) => {
    for (const search of ["?fecha_inicio=2026-11-15", "?usuario_creacion=5"]) {
      await open(page);
      await expect(menu(page, DRAFT)).toBeVisible();
      // El `replaceState` del prototipo no avisa: la URL cambió y el render aún no.
      await page.evaluate(
        (next) => History.prototype.replaceState.call(history, null, "", next),
        search,
      );
      await csv(page).click();
      await expect(page.getByText("Las pólizas aún se están actualizando"), search).toBeVisible();
      expect((await state(page)).exports, search).toEqual([]);
    }
  });

  test("con un responsable, exporta solo lo que devolvió el servidor", async ({ page }) => {
    await open(page, { search: "?usuario_creacion=5" });
    await expect(menu(page, CANCELLED)).toBeVisible();
    await csv(page).click();
    await expect.poll(async () => (await state(page)).exports.length).toBe(1);
    const lines = (await state(page)).exports[0].text.trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Beto Sol");
  });

  test("espera a las sucursales; si fallan, lo dice en vez de exportar ids, y las vuelve a pedir", async ({ page }) => {
    await open(page, { mode: { branches: "hold" } });
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect(csv(page)).toBeDisabled();
    await expect(pdf(page)).toBeDisabled();
    await release(page, "branches");
    await expect(csv(page)).toBeEnabled();

    await open(page, { mode: { branches: "fail" } });
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect(csv(page)).toBeEnabled();
    await setMode(page, { branches: "ok" });
    await csv(page).click();
    await expect(page.getByText("No se pudieron cargar los nombres de las sucursales")).toBeVisible();
    expect((await state(page)).exports).toEqual([]);
    // El clic las volvió a pedir.
    await search(page).fill("MATRIZ");
    await expect(menu(page, DRAFT)).toBeVisible();
    await csv(page).click();
    await expect.poll(async () => (await state(page)).exports.length).toBe(1);
    expect((await state(page)).exports[0].text).toContain(",MATRIZ,");
    expect((await state(page)).exports[0].text).not.toContain("Sucursal #");
  });

  test("abrir un diálogo desde la página 2 no regresa la tabla a la primera", async ({ page }) => {
    await open(page, { extra: manyRows });
    await expect(menu(page, DRAFT)).toBeVisible();
    await page.getByRole("button", { name: /siguiente/i }).click();
    await expect(menu(page, DRAFT)).toHaveCount(0);
    await chooseAction(page, "DIA-129", "Ver detalle");
    await expect(dialogs(page)).toContainText("DIA-129");
    await expect(menu(page, "DIA-129")).toHaveCount(1);
    await expect(menu(page, DRAFT)).toHaveCount(0);
  });
});

test.describe("acciones con un filtro", () => {
  const confirm = (page: Page, name: string) =>
    dialogs(page).getByRole("button", { name, exact: true });
  /** Las dos variantes cargadas: la del filtro (en pantalla) y la completa. */
  const openFiltered = async (page: Page) => {
    await open(page, { search: "?fecha_inicio=2026-11-01" });
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect.poll(async () => Object.keys(await cachedRows(page)).length).toBe(2);
  };

  test("contabilizar sin poder releer deja la fila al día en las dos variantes", async ({ page }) => {
    await openFiltered(page);
    await setMode(page, { afterWrite: "fail" });
    await chooseAction(page, DRAFT, "Contabilizar");
    await confirm(page, "Contabilizar").click();
    await expect(page.getByText("Póliza contabilizada correctamente")).toBeVisible();
    const expected = ["1:Contabilizada", "2:Contabilizada", "3:Cancelada"];
    expect(await cachedRows(page)).toEqual({ [ALL]: expected, [FROM_1]: expected });
    // La respuesta no trae el responsable: la fila lo conserva.
    await expect(row(page, DRAFT)).toContainText("Ana Ruiz");
  });

  test("la contrapóliza aparece en las dos variantes", async ({ page }) => {
    await openFiltered(page);
    await chooseAction(page, POSTED, "Cancelar póliza");
    await dialogs(page).getByRole("textbox").fill("Se duplicó");
    await confirm(page, "Cancelar póliza").click();
    await expect(row(page, "POL-000050")).toContainText("Contrapóliza");
    const expected = ["50:Contabilizada", "1:Borrador", "2:Cancelada", "3:Cancelada"];
    await expect.poll(() => cachedRows(page)).toEqual({ [ALL]: expected, [FROM_1]: expected });
  });

  test("eliminar la quita de las dos; si falla, vuelve a las dos en su lugar", async ({ page }) => {
    await openFiltered(page);
    const before = await cachedRows(page);
    await setMode(page, { delete: "hold" });
    await chooseAction(page, DRAFT, "Eliminar borrador");
    await confirm(page, "Eliminar permanentemente").click();
    const without = ["2:Contabilizada", "3:Cancelada"];
    await expect.poll(() => cachedRows(page)).toEqual({ [ALL]: without, [FROM_1]: without });
    await expect.poll(() => writes(page)).toEqual(["delete /finanzas/polizas/1/"]);
    await setMode(page, { all: "fail", "2026-11-01": "fail" });
    await release(page, "delete", 500);
    await expect.poll(() => cachedRows(page)).toEqual(before);
    await expect(row(page, DRAFT)).toBeVisible();
  });

  test("un filtro en su primera carga se vuelve a pedir y trae el estatus nuevo", async ({ page }) => {
    await open(page);
    await chooseAction(page, DRAFT, "Contabilizar");
    await setMode(page, { "2026-11-01": "hold" });
    await changeUrl(page, "?fecha_inicio=2026-11-01");
    await expect.poll(() => countRequests(page, FROM_1)).toBe(1);
    await confirm(page, "Contabilizar").click();
    await expect.poll(() => countRequests(page, FROM_1)).toBe(2);
    await release(page, "2026-11-01");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await expect(row(page, DRAFT)).toContainText("Contabilizada");
  });
});

test.describe("permisos", () => {
  test("solo lectura: sin alta, se exporta y las escrituras se ven deshabilitadas", async ({ page }) => {
    await open(page, { permissions: ["R-CONTABILIDAD"] });
    await expect(menu(page, DRAFT)).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Nueva póliza" })).toHaveCount(0);
    await expect(csv(page)).toBeEnabled();
    await menu(page, DRAFT).click();
    for (const name of ["Contabilizar", "Cancelar póliza", "Eliminar borrador"]) {
      // Por el inicio: el motivo del permiso también dice "cancelar pólizas".
      const item = page.getByRole("menuitem", { name: new RegExp(`^${name}`) });
      await expect(item).toHaveAttribute("aria-disabled", "true");
    }
  });
});
