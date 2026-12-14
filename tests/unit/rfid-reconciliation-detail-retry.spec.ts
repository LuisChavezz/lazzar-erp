import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1099: el detalle de un encuadre RFID cuando su carga falla. Monta el
 * `RfidReconciliationDetailDialog` REAL en Chromium, con su cliente HTTP y
 * TanStack Query; solo se simula la red (como `shipping-dialogs.spec.ts`).
 * "Reintentar" sale solo en lo reintentable (red, timeout, 5xx, 408, 429) y
 * relee el detalle; un 403 se pide una sola vez y no lo ofrece.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;
const DETAIL_PATH = "/compras/recepcion-rfid-encuadres/39/";

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Dialog = window.__modules[4].RfidReconciliationDetailDialog;
  var h = React.createElement;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  var session = {
    expires: "2099-01-01T00:00:00.000Z",
    user: { id: "1", role: "user", permissions: ["R-WMS-RECEPCIONES"] },
  };
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client },
        h(Dialog, { reconciliationId: 39, open: true, onOpenChange: function () {} }))));
`;

const noComponent = (name: string) => `exports.${name} = function () { return null; };`;

const reconciliation = {
  id: 39, tipo_origen: "OC", orden_compra: 10, orden_compra_folio: "OC-1-10", op: null, op_folio: null,
  recepcion: null, recepcion_folio: null, recepcion_estatus: null, empresa: 1, sucursal: 1, proveedor: 1,
  proveedor_nombre: "ACME", almacen: 8, almacen_nombre: "PRODUCTO TERMINADO", usuario: 1, usuario_nombre: "X",
  serie_codigo: "RC", fecha_recepcion: "2026-12-02T14:00:00-06:00", remision: null, factura_referencia: null,
  observaciones: null, estatus: "CANCELADO", estatus_label: "Cancelado", activo: false,
  created_at: "2026-12-02T14:00:00-06:00", updated_at: "2026-12-02T14:00:00-06:00", aceptado_por: null,
  aceptado_por_nombre: null, fecha_aceptacion: null, motivo_cancelacion: "Prueba",
  fecha_cancelacion: "2026-12-02T15:00:00-06:00", cancelado_por: 1, cancelado_por_nombre: "X",
  total_esperado: "5", total_leido: "0", total_sin_asignar: "0", completo: false,
  resumen: { total_esperado: "5", total_leido: "0", total_sin_asignar: "0", completo: false, detalle: [] },
};

interface FakeResponse {
  status: number;
  body: unknown;
}

let script: string | undefined;

/** `responses`: lo que responde el detalle en cada petición, en orden; luego, 200. */
const mount = async (page: Page, responses: FakeResponse[]) => {
  const backend = { requests: 0 };
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/rfid-reconciliations/components/RfidReconciliationDetailDialog",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
      stubs: {
        "next/link": `exports.__esModule = true; exports.default = "a";`,
        "next/navigation": `exports.useRouter = function () { return { push: function () {} }; };`,
        // Fuera de lo que se prueba: lecturas, antena y la recepción ligada.
        "@/src/features/rfid-reconciliations/components/RfidReconciliationReads": noComponent(
          "RfidReconciliationReads",
        ),
        "@/src/features/rfid-reconciliations/components/RfidReconciliationScanPanel": noComponent(
          "RfidReconciliationScanPanel",
        ),
        "@/src/features/receipts/components/ReceiptDetailDialog": noComponent("ReceiptDetailDialog"),
      },
    },
  );
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const reply = ({ status, body }: FakeResponse) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.startsWith("/api/auth/")) return reply({ status: 200, body: {} });
    if (url.pathname === `/api/v1${DETAIL_PATH}`) {
      backend.requests += 1;
      return reply(responses.shift() ?? { status: 200, body: reconciliation });
    }
    if (url.pathname.startsWith("/api/v1/")) return reply({ status: 200, body: {} });
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(ORIGIN);
  expect(loadErrors).toEqual([]);
  return backend;
};

const serverError: FakeResponse = { status: 503, body: { detail: "simulado" } };
const errorTitle = (page: Page) => page.getByText("Error al cargar el encuadre", { exact: true });
const retryButton = (page: Page) => page.getByRole("button", { name: "Reintentar" });

test("un 503: Intenta de nuevo con Reintentar, que relee el detalle", async ({ page }) => {
  // El primer intento y el reintento automático fallan.
  const backend = await mount(page, [serverError, serverError]);
  await expect(page.getByText("No se pudo cargar el encuadre #39. Intenta de nuevo.")).toBeVisible();
  expect(backend.requests).toBe(2);

  await retryButton(page).click();

  await expect(page.getByText("Encuadre cancelado")).toBeVisible();
  await expect(errorTitle(page)).toHaveCount(0);
  expect(backend.requests).toBe(3);
});

for (const status of [408, 429]) {
  test(`un ${status}: también ofrece Reintentar`, async ({ page }) => {
    await mount(page, [{ status, body: {} }, { status, body: {} }]);
    await expect(errorTitle(page)).toBeVisible();
    await expect(retryButton(page)).toBeVisible();
  });
}

test("un 403: el motivo del backend, sin Reintentar y pedido una sola vez", async ({ page }) => {
  const backend = await mount(page, [{ status: 403, body: { detail: "No tiene permiso para ver encuadres." } }]);
  await expect(page.getByText("No tiene permiso para ver encuadres.")).toBeVisible();
  await expect(retryButton(page)).toHaveCount(0);
  expect(backend.requests).toBe(1);
});

test("un 404: el aviso fijo, sin Reintentar", async ({ page }) => {
  const backend = await mount(page, [{ status: 404, body: { detail: "No encontrado." } }]);
  await expect(page.getByText("No tienes acceso a este encuadre o ya no existe.")).toBeVisible();
  await expect(retryButton(page)).toHaveCount(0);
  expect(backend.requests).toBe(1);
});

test("Reintentar sin conexión: se ve el cargador, no un cuerpo vacío", async ({ page, context }) => {
  await mount(page, [serverError, serverError]);
  await expect(retryButton(page)).toBeVisible();

  await context.setOffline(true);
  await retryButton(page).click();

  await expect(page.getByText("Cargando el encuadre...")).toBeVisible();
  await expect(errorTitle(page)).toHaveCount(0);

  await context.setOffline(false);
  await expect(page.getByText("Encuadre cancelado")).toBeVisible();
});
