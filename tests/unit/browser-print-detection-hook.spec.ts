import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1104: en `useBrowserPrintDevices` solo la ÚLTIMA detección escribe estado.
 * Monta el hook REAL en Chromium con un `window.BrowserPrint` falso que deja
 * pendientes los callbacks de cada detección, para resolverlos en el orden que
 * se quiera: una detección vieja que termina después de un "Reintentar" no pisa
 * el resultado del reintento. No habla con ningún agente real.
 */

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var useBrowserPrintDevices = window.__modules[2].useBrowserPrintDevices;
  var h = React.createElement;

  // Cada getDefaultDevice queda pendiente en __pending con sus callbacks.
  window.__pending = [];
  window.BrowserPrint = {
    getDefaultDevice: function (_type, success, error) {
      window.__pending.push({ success: success, error: error });
    },
    getLocalDevices: function (success) { success([]); },
  };

  function Probe() {
    var hook = useBrowserPrintDevices();
    window.__hook = hook;
    return h("output", { "data-status": hook.status, "data-devices": hook.devices.map(function (d) { return d.uid; }).join(",") });
  }

  ReactDOMClient.createRoot(document.getElementById("root")).render(h(Probe));
`;

const ORIGIN = "http://harness.test";
let script: string | undefined;

interface HarnessWindow {
  __pending: { success: (device: unknown) => void; error: (detail: unknown) => void }[];
  __hook: { handleSdkReady: () => void; retry: () => void };
}

const open = async (page: Page) => {
  script ??= bundleForBrowser([
    "react",
    "react-dom/client",
    "@/src/features/rfid-labels/hooks/useBrowserPrintDevices",
  ]);
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => !!(window as unknown as HarnessWindow).__hook);
  return errors;
};

const output = (page: Page) => page.locator("output");

test("una detección vieja que termina después del reintento no pisa su resultado", async ({ page }) => {
  const errors = await open(page);

  // Primera detección (al cargar el SDK) y un "Reintentar" mientras sigue pendiente.
  await page.evaluate(() => (window as unknown as HarnessWindow).__hook.handleSdkReady());
  await expect(output(page)).toHaveAttribute("data-status", "detectando");
  await page.evaluate(() => (window as unknown as HarnessWindow).__hook.retry());
  await page.waitForFunction(() => (window as unknown as HarnessWindow).__pending.length === 2);

  // El reintento responde primero, con una impresora.
  await page.evaluate(() => (window as unknown as HarnessWindow).__pending[1].success({ uid: "B", name: "Zebra B" }));
  await expect(output(page)).toHaveAttribute("data-status", "detectado");
  await expect(output(page)).toHaveAttribute("data-devices", "B");

  // La primera termina después, con un error: no cambia nada.
  await page.evaluate(() => (window as unknown as HarnessWindow).__pending[0].error(""));
  await page.waitForTimeout(100);
  await expect(output(page)).toHaveAttribute("data-status", "detectado");
  await expect(output(page)).toHaveAttribute("data-devices", "B");
  expect(errors).toEqual([]);
});

test("sin reintento, la única detección sí escribe su resultado", async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as unknown as HarnessWindow).__hook.handleSdkReady());
  await page.evaluate(() => (window as unknown as HarnessWindow).__pending[0].error(""));
  await expect(output(page)).toHaveAttribute("data-status", "no-detectado");
});
