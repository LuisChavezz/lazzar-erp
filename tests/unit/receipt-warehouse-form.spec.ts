import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";
import {
  PURCHASE_PT_WAREHOUSE_MISSING_MESSAGE,
  PURCHASE_PT_WAREHOUSE_REASON,
} from "../../src/features/receipts/utils/receiptWarehouse";
import { SERIES_SUCURSAL_EMPTY_MESSAGE } from "../../src/features/receipts/schemas/receipt.schema";

/**
 * EC-1124: el almacén y la serie de Nueva Recepción y del alta de encuadre RFID
 * en pantalla. Monta el `ReceiptStepManager` y el `RfidReconciliationCreateDialog`
 * REALES; solo se sustituyen las acciones del servicio. `window.__almacenes` y
 * `window.__series` son el catálogo que responde el onboarding en cada lectura.
 */

const NAVIGATION_STUB = `
  exports.usePathname = function () { return "/"; };
  exports.useSearchParams = function () { return new URLSearchParams(); };
  exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
`;
const SESSION_STUB = `
  exports.useSession = function () { return { data: null, status: "unauthenticated" }; };
`;

const CATALOG = `
  window.__ALM00 = { id_almacen: 42, codigo: "ALM-00", nombre: "PRODUCTO TERMINADO", sucursal_id: 1,
    requiere_ubicacion: false, tipo_almacen: "PT", es_producto_terminado: true };
  window.__TELAS = { id_almacen: 7, codigo: "TEL", nombre: "TELAS", sucursal_id: 1,
    requiere_ubicacion: false, tipo_almacen: "MP", es_producto_terminado: false };
  // Banderas puestas antes de montar (\`addInitScript\`): con o sin ALM-00, con o sin RT.
  var flags = window.__catalogFlags || { alm00: true, series: true };
  window.__almacenes = flags.alm00 ? [window.__TELAS, window.__ALM00] : [window.__TELAS];
  window.__series = flags.series
    ? [{ id_serie_folio: 1, tipo_documento: "RECEPCION", serie: "RT", sucursal_id: 1 }]
    : [];
  window.__ocPT = {
    id: 211, folio: "O-1-211", tipo_compra: "PT", estatus: 3, proveedor_id: 1, proveedor_nombre: "ACME",
    sucursal_id: 1, almacen_id: 7, fecha_oc: "2026-12-01",
    detalle: [{
      id: 227, producto_id: 1, producto_nombre: "Chamarra", producto_codigo: "CH", producto_cod_proscai: null,
      producto_variante_id: null, producto_variante_sku: null, producto_variante_color: null,
      producto_variante_talla: null, cantidad_ordenada: "1", cantidad_recibida: "0", cantidad_pendiente: "1",
      descripcion: ""
    }]
  };
  window.__onboarding = function () {
    return Promise.resolve({
      user: { id: 1, email: "x" }, empresa_id: 1,
      catalogos: {
        almacenes: JSON.parse(JSON.stringify(window.__almacenes)),
        ubicaciones: [],
        series_recepcion: JSON.parse(JSON.stringify(window.__series))
      },
      busqueda: { ordenes_compra: [JSON.parse(JSON.stringify(window.__ocPT))], ordenes_produccion: [], salidas_maquila: [] }
    });
  };
`;

const RECEIPT_HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var Manager = window.__modules[4].ReceiptStepManager;
  var useReceiptPendingCreate = window.__modules[5].useReceiptPendingCreate;
  var h = React.createElement;
  var Root = function () {
    var retryTargetRef = React.useRef(null);
    var pendingCreate = useReceiptPendingCreate({ retryTargetRef: retryTargetRef });
    return h(Manager, { pendingCreate: pendingCreate, retryTargetRef: retryTargetRef });
  };
  ${CATALOG}
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null, h(Query.QueryClientProvider, { client: window.__client }, h(Root))));
`;

const RFID_HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var Dialog = window.__modules[4].RfidReconciliationCreateDialog;
  var h = React.createElement;
  ${CATALOG}
  window.__creates = 0;
  var client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  window.__client = client;
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null, h(Query.QueryClientProvider, { client: client },
      h(Dialog, { open: true, onClose: function () {}, onCreated: function () {} }))));
`;

interface HarnessWindow {
  __almacenes: unknown[];
  __ALM00: unknown;
  __TELAS: unknown;
  __creates: number;
  __client: { invalidateQueries: (filters?: { queryKey: unknown[] }) => Promise<void> };
}

const ORIGIN = "http://harness.test";
const scripts: Record<string, string> = {};

const mount = async (page: Page, kind: "receipt" | "rfid", flags: { alm00: boolean; series: boolean }) => {
  await page.addInitScript((value) => {
    (window as unknown as { __catalogFlags: unknown }).__catalogFlags = value;
  }, flags);
  scripts[kind] ??=
    kind === "receipt"
      ? bundleForBrowser(
          [
            "react",
            "react-dom/client",
            "@tanstack/react-query",
            "@radix-ui/themes",
            "@/src/features/receipts/components/ReceiptStepManager",
            "@/src/features/receipts/hooks/useCreateReceipt",
          ],
          {
            aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
            stubs: {
              "next/navigation": NAVIGATION_STUB,
              "next-auth/react": SESSION_STUB,
              "@/src/features/receipts/services/actions": `
                exports.getReceiptOnboargingData = function () { return window.__onboarding(); };
                exports.createReceipt = function () { return Promise.reject(new Error("sin alta en esta prueba")); };
              `,
            },
          },
        )
      : bundleForBrowser(
          [
            "react",
            "react-dom/client",
            "@tanstack/react-query",
            "@radix-ui/themes",
            "@/src/features/rfid-reconciliations/components/RfidReconciliationCreateDialog",
          ],
          {
            aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
            stubs: {
              "next/navigation": NAVIGATION_STUB,
              "next-auth/react": SESSION_STUB,
              "@/src/features/rfid-reconciliations/services/actions": `
                exports.getRfidReconciliationOnboarding = function () { return window.__onboarding(); };
                exports.createRfidReconciliation = function () {
                  window.__creates += 1;
                  return Promise.reject(new Error("sin alta en esta prueba"));
                };
              `,
            },
          },
        );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const harness = kind === "receipt" ? RECEIPT_HARNESS : RFID_HARNESS;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(scripts[kind])}${inline(harness)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(ORIGIN);
  expect(errors).toEqual([]);
};

const openReceiptForm = async (page: Page, catalog: { alm00: boolean; series?: boolean }) => {
  await mount(page, "receipt", { alm00: catalog.alm00, series: catalog.series ?? true });
  await page.getByText("O-1-211", { exact: true }).click();
  await page.getByRole("button", { name: /Siguiente: Registrar Recepción/ }).click();
};

const almacen = (page: Page) => page.locator("select[name=almacen]");

test.describe("Nueva Recepción: almacén de una OC PT (EC-1124)", () => {
  test("con ALM-00, fijo ahí aunque la OC traiga otro almacén, y dice por qué", async ({ page }) => {
    await openReceiptForm(page, { alm00: true });
    await expect(almacen(page)).toHaveValue("42");
    await expect(almacen(page)).toBeDisabled();
    await expect(page.getByText(PURCHASE_PT_WAREHOUSE_REASON)).toBeVisible();
    await expect(page.getByRole("button", { name: "Registrar Recepción" })).toBeEnabled();
  });

  test("sin ALM-00 en la sucursal: aviso, almacén y registro bloqueados", async ({ page }) => {
    await openReceiptForm(page, { alm00: false });
    await expect(page.getByRole("alert").filter({ hasText: PURCHASE_PT_WAREHOUSE_MISSING_MESSAGE })).toBeVisible();
    await expect(almacen(page)).toBeDisabled();
    await expect(almacen(page)).toHaveValue("0");
    await expect(page.getByRole("button", { name: "Registrar Recepción" })).toBeDisabled();
  });

  test("si un refetch trae el ALM-00, el almacén fijo toma su valor (no se queda en 0)", async ({ page }) => {
    await openReceiptForm(page, { alm00: false });
    await expect(almacen(page)).toHaveValue("0");

    await page.evaluate(async () => {
      const w = window as unknown as HarnessWindow;
      w.__almacenes = [w.__TELAS, w.__ALM00];
      await w.__client.invalidateQueries({ queryKey: ["receipt-onboarding-data"] });
    });

    await expect(almacen(page)).toHaveValue("42");
    await expect(almacen(page)).toBeDisabled();
    await expect(page.getByText(PURCHASE_PT_WAREHOUSE_REASON)).toBeVisible();
    await expect(page.getByRole("button", { name: "Registrar Recepción" })).toBeEnabled();
  });
});

test.describe("Nuevo encuadre RFID (EC-1124)", () => {
  const openRfidForm = async (page: Page, catalog: { alm00: boolean; series: boolean }) => {
    await mount(page, "rfid", catalog);
    await page.getByText("O-1-211", { exact: true }).click();
    await page.getByRole("button", { name: /Siguiente: Datos del encuadre/ }).click();
  };

  test("sin RT ni RZ en la sucursal: aviso y alta bloqueada antes de enviar", async ({ page }) => {
    await openRfidForm(page, { alm00: true, series: false });
    await expect(page.getByRole("alert").filter({ hasText: SERIES_SUCURSAL_EMPTY_MESSAGE })).toBeVisible();
    await expect(page.locator("select[name=serie_codigo]")).toBeDisabled();
    const crear = page.getByRole("button", { name: "Crear encuadre" });
    await expect(crear).toBeDisabled();
    await crear.click({ force: true });
    expect(await page.evaluate(() => (window as unknown as HarnessWindow).__creates)).toBe(0);
  });

  test("con RT, la serie se elige y el almacén de la OC PT queda fijo en ALM-00", async ({ page }) => {
    await openRfidForm(page, { alm00: true, series: true });
    await expect(page.locator("select[name=serie_codigo]")).toBeEnabled();
    await expect(page.locator("select[name=serie_codigo]")).toHaveValue("");
    await expect(almacen(page)).toHaveValue("42");
    await expect(almacen(page)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Crear encuadre" })).toBeEnabled();
  });

  test("si un refetch trae el ALM-00, el almacén fijo toma su valor (no se queda en 0)", async ({ page }) => {
    await openRfidForm(page, { alm00: false, series: true });
    await expect(almacen(page)).toHaveValue("0");
    await expect(page.getByRole("button", { name: "Crear encuadre" })).toBeDisabled();

    await page.evaluate(async () => {
      const w = window as unknown as HarnessWindow;
      w.__almacenes = [w.__TELAS, w.__ALM00];
      await w.__client.invalidateQueries();
    });

    await expect(almacen(page)).toHaveValue("42");
    await expect(almacen(page)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Crear encuadre" })).toBeEnabled();
  });
});
