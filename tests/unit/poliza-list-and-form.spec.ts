import { expect, test, type Page } from "@playwright/test";
import {
  chooseAction,
  createDialog,
  dialogs,
  fillPolizaForm,
  menu,
  open,
  row,
  state,
  writes,
} from "./support/polizaListHarness";

/**
 * EC-1006: la lista, el detalle y el alta reales de pólizas, solo con el HTTP
 * simulado. Cubre los 6 tipos de origen (los datos reales aún no tienen
 * ninguno), valores nulos, pólizas vacías y contrapólizas.
 */

/** Los 6 tipos: folio en la póliza, lo que se ve con valor y lo que se ve sin él. */
const ORIGENES = [
  ["Factura", "F-00012", "Factura", "Factura sin folio"],
  ["FacturaProveedor", "PROV-88", "Factura de proveedor", "Factura de proveedor sin folio"],
  ["NotaCredito", "NC-7", "Nota de crédito", "Nota de crédito sin folio"],
  ["Cobro", "COB-00023", "Cobro", "Cobro sin folio"],
  ["Pago", "SPEI-77", "Pago", "Pago sin referencia"],
  ["MovimientoBancario", "COMISION-3", "Movimiento bancario", "Movimiento bancario sin referencia"],
] as const;

const ORIGEN_ID = 4321;

const posted = { estatus: "Contabilizada", usuario_creacion_nombre: "Motor Contable" };

const detail = (page: Page) => dialogs(page);
const closeDetail = async (page: Page) => {
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(0);
};
const tile = (page: Page, label: string) =>
  detail(page).locator("div").filter({ has: page.getByText(label, { exact: true }) }).last();

test.describe("origen en la lista y en el detalle", () => {
  for (const [origen_tipo, folio, tipo, missing] of ORIGENES) {
    test(`${origen_tipo}: con valor y sin él`, async ({ page }) => {
      const origen = { ...posted, origen_tipo, origen_id: ORIGEN_ID };
      await open(page, {
        extra: [
          { ...origen, id: 11, folio: "CON-VALOR", origen_folio: folio },
          { ...origen, id: 12, folio: "SIN-VALOR", origen_folio: null },
        ],
      });

      const cell = row(page, "CON-VALOR").locator("td").first();
      await expect(cell).toContainText(folio);
      await expect(cell).toContainText("Contabilizada");
      const link = cell.locator("a");
      if (origen_tipo === "Factura") {
        await expect(link).toHaveText(folio);
        await expect(link).toHaveAttribute("href", `/finance/invoicing/${ORIGEN_ID}?from=polizas`);
      } else {
        await expect(link).toHaveCount(0);
        await expect(cell.getByTitle(`${tipo} ${folio}`)).toHaveText(folio);
      }

      // Sin valor: qué documento es, sin enlace y nunca su id.
      const emptyCell = row(page, "SIN-VALOR").locator("td").first();
      await expect(emptyCell).toContainText(missing);
      await expect(emptyCell.locator("a")).toHaveCount(0);
      await expect(row(page, "SIN-VALOR")).not.toContainText(String(ORIGEN_ID));

      await chooseAction(page, "CON-VALOR", "Ver detalle");
      await expect(tile(page, "Origen")).toContainText(`${tipo} ${folio}`);
      await expect(tile(page, "Origen").locator("a")).toHaveCount(origen_tipo === "Factura" ? 1 : 0);
      await expect(tile(page, "Responsable")).toContainText("Motor Contable");
      await closeDetail(page);
      await chooseAction(page, "SIN-VALOR", "Ver detalle");
      await expect(tile(page, "Origen")).toContainText(missing);
      await expect(detail(page)).not.toContainText(String(ORIGEN_ID));
    });
  }

  test("sin acceso a Facturación, la factura es texto", async ({ page }) => {
    // Hoy quien abre Pólizas también puede abrir Facturación: se simula una sesión sin permisos.
    await open(page, {
      permissions: [],
      extra: [{ ...posted, id: 11, folio: "CON-VALOR", origen_tipo: "Factura", origen_id: 5, origen_folio: "F-5" }],
    });
    const cell = row(page, "CON-VALOR").locator("td").first();
    await expect(cell).toContainText("F-5");
    await expect(cell.locator("a")).toHaveCount(0);
  });

  test("sin origen: «Sin origen» o «Contrapóliza», nunca «Manual»", async ({ page }) => {
    await open(page, {
      extra: [
        { ...posted, id: 11, folio: "REV-MANUAL", poliza_reversa_de: 2 },
        {
          ...posted,
          id: 12,
          folio: "REV-FACTURA",
          poliza_reversa_de: 2,
          origen_tipo: "Factura",
          origen_id: 5,
          origen_folio: "F-5",
        },
        // Automática anterior al campo: su línea sí apunta a una factura.
        { ...posted, id: 13, folio: "VIEJA", concepto: "Factura por cobrar F-1" },
      ],
    });
    await expect(row(page, "REV-MANUAL")).toContainText("Contrapóliza");
    await expect(row(page, "REV-FACTURA").locator("a")).toHaveText("F-5");
    await expect(row(page, "VIEJA")).toContainText("Sin origen");
    await expect(page.getByText("Manual", { exact: true })).toHaveCount(0);
    await chooseAction(page, "REV-MANUAL", "Ver detalle");
    await expect(tile(page, "Origen")).toContainText("Contrapóliza");
  });

  test("cancelar una automática: su contrapóliza muestra el mismo origen", async ({ page }) => {
    await open(page, {
      extra: [{ ...posted, id: 11, folio: "POL-000011", origen_tipo: "Cobro", origen_id: 8, origen_folio: "COB-8" }],
    });
    await chooseAction(page, "POL-000011", "Cancelar póliza");
    await detail(page).getByRole("textbox").fill("Se duplicó");
    await detail(page).getByRole("button", { name: "Cancelar póliza", exact: true }).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, "POL-000011")).toContainText("COB-8");
    await expect(row(page, "POL-000011")).toContainText("Cancelada");
    await expect(row(page, "POL-000050")).toContainText("COB-8");
    await expect(row(page, "POL-000050")).toContainText("Contabilizada");
  });
});

test.describe("nulos, póliza vacía y cuadre", () => {
  const empty = {
    id: 31,
    folio: null,
    fecha: null,
    concepto: null,
    usuario_creacion: null,
    usuario_creacion_nombre: null,
    sucursal: 7,
    total_cargos: "0.00",
    total_abonos: "0.00",
    cuadre_correcto: true,
    poliza_detalles: [],
  };
  const unbalanced = { id: 32, folio: "DESCUADRADA", total_abonos: "90.00", cuadre_correcto: false };

  test("una póliza vacía y sin datos se ve sin «null», y no se puede contabilizar", async ({ page }) => {
    // Primera fila: un `null` ahí sacaría sus columnas de la búsqueda.
    await open(page, { hidden: { all: [1, 2, 3] }, extra: [empty, unbalanced] });
    await expect(row(page, "#31")).toContainText("Sin importes");
    await expect(row(page, "#31")).not.toContainText("Cuadra");
    await expect(row(page, "#31").locator("td").first()).toHaveText(/^—Sin origenBorrador$/);
    await expect(row(page, "#31")).not.toContainText(/null|undefined|\$/);
    await expect(row(page, "#31")).toContainText("0.00");
    await menu(page, "#31").click();
    await expect(page.getByRole("menuitem", { name: /sin importes/ })).toHaveAttribute("aria-disabled", "true");
    await page.keyboard.press("Escape");

    await chooseAction(page, "#31", "Ver detalle");
    await expect(tile(page, "Cuadre")).toContainText("Sin importes");
    await expect(tile(page, "Responsable")).toContainText("—");
    await expect(tile(page, "Sucursal")).toContainText("Sucursal #7");
    await expect(detail(page)).toContainText("Esta póliza no tiene movimientos registrados.");
    await expect(detail(page)).not.toContainText(/null|undefined/);
    await closeDetail(page);

    await page.getByPlaceholder(/^Buscar póliza/).fill("DESCUADRADA");
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(row(page, "DESCUADRADA")).toContainText("No cuadra");
    await menu(page, "DESCUADRADA").click();
    await expect(page.getByRole("menuitem", { name: /no cuadra/ })).toHaveAttribute("aria-disabled", "true");
    expect(await writes(page)).toEqual([]);
  });

  test("los movimientos usan la cuenta que traen, también una fuera del catálogo o ya perdida", async ({ page }) => {
    const line = {
      poliza: 33, centro_costo: null, cargo: "0.00", abono: "0.00", referencia: null, observaciones: null,
      factura: null, factura_proveedor: null, pago: null, cobro: null, movimiento_bancario: null,
    };
    await open(page, {
      extra: [
        {
          id: 33,
          poliza_detalles: [
            // Llegan desordenadas: manda `orden`.
            { ...line, id: 2, orden: 2, abono: "100.00", cuenta_contable: null, cuenta_contable_codigo: null, cuenta_contable_nombre: null },
            { ...line, id: 1, orden: 1, cargo: "100.00", cuenta_contable: 99, cuenta_contable_codigo: "4199", cuenta_contable_nombre: "Ventas viejas" },
          ],
        },
      ],
    });
    await chooseAction(page, "DIA-33", "Ver detalle");
    await expect(detail(page).locator("tbody tr")).toHaveText([/^4199·Ventas viejas—100\.00/, /^——0\.00100\.00/]);
    await expect(detail(page)).not.toContainText("Cuenta #");
  });

  test("todo eso sale igual en la exportación", async ({ page }) => {
    await open(page, {
      hidden: { all: [1, 2, 3] },
      extra: [
        empty,
        { ...posted, id: 34, folio: "POL-34", origen_tipo: "Pago", origen_id: ORIGEN_ID, origen_folio: null },
        { ...posted, id: 35, folio: "POL-35", poliza_reversa_de: 34 },
      ],
    });
    await expect(row(page, "POL-35")).toBeVisible();
    await page.getByRole("button", { name: "Exportar pólizas a Excel" }).click();
    await expect.poll(async () => (await state(page)).exports.length).toBe(1);
    const [, ...lines] = (await state(page)).exports[0].text.split("\n");
    expect(lines).toEqual([
      ",,Sin origen,Borrador,#31,Sin importes,Diario,,,Sucursal #7,0,0",
      "10 nov 2026,Pago,Pago sin referencia,Contabilizada,POL-34,Cuadra,Diario,Asiento 34,Motor Contable,MATRIZ,100,100",
      "10 nov 2026,,Contrapóliza,Contabilizada,POL-35,Cuadra,Diario,Asiento 35,Motor Contable,MATRIZ,100,100",
    ]);
  });
});

test.describe("alta", () => {
  const button = (page: Page, name: string) => createDialog(page).getByRole("button", { name });

  test("el cuerpo lleva solo lo que el backend guarda (sin folio), y la fila nueva trae el folio del servidor y su responsable", async ({ page }) => {
    await open(page);
    await fillPolizaForm(page, { cargo: "1160.5", abono: "1160.5" });
    // El folio no se captura: lo asigna el servidor.
    await expect(createDialog(page).getByLabel("Folio")).toHaveCount(0);
    await button(page, "Guardar borrador").click();
    await expect(page.getByText("Borrador de póliza POL-000009 guardado")).toBeVisible();
    await expect(row(page, "POL-000009")).toContainText("Ana Ruiz");
    await expect(row(page, "POL-000009")).toContainText("Sin origen");
    await expect(row(page, "POL-000009")).toContainText("1,160.50");
    expect((await state(page)).writes).toEqual([
      [
        "post",
        "/finanzas/polizas/",
        {
          sucursal: 1,
          centro_costo: null,
          tipo: "Diario",
          concepto: null,
          poliza_detalles: [
            { cuenta_contable: 10, centro_costo: null, cargo: "1160.50", abono: "0.00", referencia: null, observaciones: null, orden: 1 },
            { cuenta_contable: 11, centro_costo: null, cargo: "0.00", abono: "1160.50", referencia: null, observaciones: null, orden: 2 },
          ],
        },
      ],
    ]);
  });

  test("descuadrada se guarda como borrador «No cuadra», pero no se puede contabilizar", async ({ page }) => {
    await open(page);
    await fillPolizaForm(page, { abono: "90" });
    await expect(createDialog(page)).toContainText("La póliza no cuadra: diferencia de 10.00");
    await expect(button(page, "Guardar y contabilizar")).toBeDisabled();
    await button(page, "Guardar borrador").click();
    await expect(row(page, "POL-000009")).toContainText("No cuadra");
    expect(await writes(page)).toEqual(["post /finanzas/polizas/"]);
  });

  test("con cargo y abono en el mismo movimiento no se envía", async ({ page }) => {
    await open(page);
    await fillPolizaForm(page);
    await createDialog(page).getByLabel("Abono", { exact: true }).first().fill("5");
    await button(page, "Guardar borrador").click();
    await expect(createDialog(page)).toContainText("Captura cargo o abono, no ambos");
    expect(await writes(page)).toEqual([]);
  });

  test("conserva su título y su subtítulo", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "+ Nueva póliza" }).click();
    await expect(createDialog(page)).toContainText("Nueva Póliza");
    await expect(createDialog(page)).toContainText("Asiento contable de partida doble");
  });
});
