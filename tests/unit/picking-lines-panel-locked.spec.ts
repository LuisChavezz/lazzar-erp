import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1082: con la captura del surtido bloqueada (envío en curso o sin
 * respuesta), las lecturas del lector y de la antena RFID no mueven las
 * cantidades. El `<fieldset disabled>` del Paso 2 no alcanza a la antena, que
 * entrega sus lecturas por `onCode`; `PickingLinesPanel` las ignora con
 * `locked`. Monta el panel REAL en Chromium; la antena se sustituye por un
 * stub que expone su `onCode` (no se escanea nada de verdad).
 */

const ORIGIN = "https://harness.test";

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var PickingLinesPanel = window.__modules[2].PickingLinesPanel;
  var row = {
    pedido_detalle_talla: 761,
    producto: 10,
    producto_variante: 20,
    producto_nombre: "Bota",
    producto_variante_nombre: "Bota negra",
    producto_variante_sku: "SKU761",
    color_nombre: "NEGRO",
    talla_nombre: "30",
    cantidad_pendiente: "5",
    existencia_disponible: "5",
    maximo_picking_permitido: "5",
  };
  var limits = { "761": { pendiente: 5, disponible: null, max: 5, limitedByStock: false, stockKey: "10|20", sharedPool: false } };
  function Harness() {
    var q = React.useState({}); var quantities = q[0]; var setQuantities = q[1];
    var l = React.useState(false); var locked = l[0]; var setLocked = l[1];
    window.__setLocked = setLocked;
    return React.createElement("div", null,
      React.createElement(PickingLinesPanel, {
        rows: [row], limits: limits, quantities: quantities, observaciones: {},
        setQuantity: function (id, value) { setQuantities(function (prev) { var n = Object.assign({}, prev); n[String(id)] = value; return n; }); },
        setObservacion: function () {},
        locked: locked,
      }),
      React.createElement("pre", { "data-testid": "quantities" }, JSON.stringify(quantities))
    );
  }
  createRoot(document.getElementById("root")).render(React.createElement(Harness));
`;

/** La antena: guarda su `onCode` para que la prueba entregue lecturas. */
const RFID_STUB = `
  exports.RfidFeedStrip = function (props) { window.__rfidOnCode = props.onCode; return null; };
`;

let script: string | undefined;

const mount = async (page: Page) => {
  script ??= bundleForBrowser(
    ["react", "react-dom/client", "@/src/features/picking/components/PickingLinesPanel"],
    { stubs: { "@/src/features/rfid-scanner/components/RfidFeedStrip": RFID_STUB } },
  );
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  page.on("pageerror", (error) => console.error("Error en la página:", error.message));
  await page.goto(ORIGIN);
  await page.getByRole("button", { name: "Iniciar escaneo" }).click();
};

const quantities = (page: Page) => page.getByTestId("quantities");
const rfid = (page: Page, code: string) =>
  page.evaluate((c) => (window as unknown as { __rfidOnCode: (code: string) => { title: string } }).__rfidOnCode(c), code);

test("con la captura bloqueada, ni el lector ni la antena cambian las cantidades", async ({ page }) => {
  await mount(page);
  const scan = page.locator("#picking-scan");

  // Sin bloqueo, cada lectura suma 1 (para que la prueba distinga algo).
  await scan.fill("SKU761");
  await scan.press("Enter");
  await expect(quantities(page)).toHaveText('{"761":"1"}');
  expect((await rfid(page, "SKU761")).title).toMatch(/^\+1/);
  await expect(quantities(page)).toHaveText('{"761":"2"}');

  // Bloqueada: las dos vías responden el aviso y no tocan nada.
  await page.evaluate(() => (window as unknown as { __setLocked: (v: boolean) => void }).__setLocked(true));
  expect((await rfid(page, "SKU761")).title).toBe("Captura bloqueada");
  await scan.fill("SKU761");
  await scan.press("Enter");
  await expect(page.getByText("Captura bloqueada").first()).toBeVisible();
  await page.waitForTimeout(200);
  await expect(quantities(page)).toHaveText('{"761":"2"}');
});
