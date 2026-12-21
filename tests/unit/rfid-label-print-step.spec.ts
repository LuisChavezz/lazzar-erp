import { expect, test, type Page } from "@playwright/test";
import { mountRfid, ZPL_FIXTURE, type HarnessOptions } from "./support/rfidPrintHarness";

/**
 * "Nueva impresión" de etiquetas RFID: el lote se envía en orden, se detiene en
 * el primer fallo y se registra UNA vez con los EPC de las etiquetas que
 * pudieron salir. EC-1156 movió su bucle a `sendZplBatch`, compartido con la
 * reimpresión del historial; estas pruebas pasan igual con el bucle anterior.
 */

const lote = ZPL_FIXTURE.variante;

const preview: HarnessOptions["preview"] = (cantidad, rfidMode) => ({
  empresa: 1, sucursal: 1, cantidad, rfid_mode: rfidMode, producto: null,
  producto_variante: { id: 7, sku: "SKU-7", nombre: null, color: null, talla: null },
  preview_data: { header: "", title: "Prenda", primary_line: "SKU: 7", secondary_line: "", meta_line: "", barcode_value: "7" },
  zpl_normal: "", zpl_rfid_first: "",
  zpl_individual: (rfidMode ? lote : ZPL_FIXTURE.sinRfid).zpl_individual.slice(0, cantidad),
  etiquetas: lote.etiquetas.slice(0, cantidad),
});

/** Monta el paso 2 con `cantidad` etiquetas y la impresora ya detectada. */
const open = async (page: Page, cantidad: number, options: Partial<HarnessOptions> = {}) => {
  const harness = await mountRfid(page, {
    entry: "@/src/features/rfid-labels/components/RfidLabelPrintStep",
    render: `function App() {
      var session = Session.useRfidPrintSession();
      var state = React.useState(true);
      window.__close = function () { state[1](false); };
      return h("div", null,
        h("output", null, session.phase + (session.pending ? " pendiente" : "")),
        state[0] ? h(Entry.RfidLabelPrintStep, {
          selected: { tipo: "variante", id: 7, producto_variante_id: 7, producto_id: 1, nombre: "Prenda", sku: "SKU-7" },
          session: session, onBack: function () {}, onSuccess: function () { window.__done = true; },
        }) : null);
    }`,
    preview,
    ...options,
  });
  await page.getByRole("spinbutton").fill(String(cantidad));
  await expect(printButton(page)).toBeEnabled();
  return harness;
};

const printButton = (page: Page) => page.getByRole("button", { name: "Imprimir y registrar" });
const phase = (page: Page) => page.locator("output");
const epcs = (n: number) => lote.etiquetas.slice(0, n).map(({ epc, barcode_value, serial }) => ({ epc, barcode_value, serial }));

test("envía todo el lote en orden y lo registra como EXITO", async ({ page }) => {
  const harness = await open(page, 4);
  await printButton(page).click();
  await expect.poll(() => harness.registered.length).toBe(1);
  expect(await harness.sends()).toEqual(lote.zpl_individual.slice(0, 4));
  expect(harness.registered[0]).toEqual({
    producto_variante: 7, cantidad: 4, rfid_mode: true, printer_name: "Zebra de prueba", printer_address: "ZEBRA-1",
    status: "EXITO", zpl_enviado: lote.zpl_individual[0], observaciones: null, etiquetas: epcs(4),
  });
  await page.waitForFunction(() => (window as unknown as { __done?: boolean }).__done === true);
});

test("dos clics en el mismo tick imprimen un solo lote", async ({ page }) => {
  const harness = await open(page, 2);
  await printButton(page).evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect.poll(() => harness.registered.length).toBe(1);
  expect(await harness.sends()).toHaveLength(2);
});

test("un error detiene el lote y registra solo las confirmadas", async ({ page }) => {
  const harness = await open(page, 4, { outcomes: ["ok", "ok", "error"] });
  await printButton(page).click();
  await expect.poll(() => harness.registered.length).toBe(1);
  expect(await harness.sends()).toHaveLength(3);
  expect(harness.registered[0]).toMatchObject({
    cantidad: 2, status: "FALLIDO", etiquetas: epcs(2),
    observaciones: "Impresión detenida: 2 de 4 etiqueta(s) enviada(s). Error: Sin papel",
  });
});

test("un error en la primera no registra nada", async ({ page }) => {
  const harness = await open(page, 3, { outcomes: ["error"] });
  await printButton(page).click();
  await expect(page.getByText(/No se imprimió ninguna etiqueta y no se registró nada/)).toBeVisible();
  await expect(phase(page)).toHaveText("idle");
  expect(harness.registered).toEqual([]);
});

test("sin confirmación detiene el lote y registra también la no confirmada", async ({ page }) => {
  await page.clock.install();
  const harness = await open(page, 4, { outcomes: ["ok", "silent"] });
  await printButton(page).click();
  await expect(page.getByText("Imprimiendo 2 de 4...")).toBeVisible();
  await expect.poll(async () => (await harness.sends()).length).toBe(2);
  await page.clock.fastForward(15_000);
  await expect.poll(() => harness.registered.length).toBe(1);
  expect(harness.registered[0]).toMatchObject({ cantidad: 2, status: "FALLIDO", etiquetas: epcs(2) });
});

test("si el registro falla conserva el lote y reintenta el mismo cuerpo sin reimprimir", async ({ page }) => {
  const harness = await open(page, 3, { registerStatuses: [400] });
  await printButton(page).click();
  await expect(phase(page)).toHaveText("idle pendiente");
  await page.getByRole("button", { name: "Reintentar registro" }).click();
  await expect.poll(() => harness.registered.length).toBe(2);
  expect(harness.registered[1]).toEqual(harness.registered[0]);
  expect(await harness.sends()).toHaveLength(3);
});

test("si se desmonta a media impresión no envía el resto ni registra", async ({ page }) => {
  const harness = await open(page, 3, { outcomes: ["silent"] });
  await printButton(page).click();
  await expect.poll(async () => (await harness.sends()).length).toBe(1);
  await page.evaluate(() => {
    const target = window as unknown as { __close: () => void; __callbacks: { success: (body: string) => void }[] };
    target.__close();
    setTimeout(() => target.__callbacks[0].success(""), 50);
  });
  await page.waitForTimeout(300);
  expect(await harness.sends()).toHaveLength(1);
  expect(harness.registered).toEqual([]);
});

test("sin RFID registra la cantidad sin EPC", async ({ page }) => {
  const harness = await open(page, 2);
  await page.getByRole("checkbox").uncheck({ force: true });
  await expect(page.getByText("Visual", { exact: true })).toBeVisible();
  await expect(printButton(page)).toBeEnabled();
  await printButton(page).click();
  await expect.poll(() => harness.registered.length).toBe(1);
  expect(await harness.sends()).toEqual(ZPL_FIXTURE.sinRfid.zpl_individual.slice(0, 2));
  expect(harness.registered[0]).toMatchObject({ cantidad: 2, rfid_mode: false, status: "EXITO" });
  expect(harness.registered[0]).not.toHaveProperty("etiquetas");
});
