import { expect, type Page } from "@playwright/test";
import { bundleForBrowser } from "./browserBundle";
import { session } from "./session";

/**
 * Monta la página REAL del detalle de una OC (`PurchaseOrderPageContent`) en
 * Chromium, con su cliente HTTP y TanStack Query. Solo se simula la red.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;
export const OC_ID = 77;

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Page = window.__modules[4].PurchaseOrderPageContent;
  var Toaster = window.__modules[5].Toaster;
  var Theme = window.__modules[6].Theme;
  var h = React.createElement;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: window.__session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client },
        h(Theme, null, h(Page, { orderId: "${OC_ID}" }), h(Toaster)))));
`;

export const receipt = (estatus: number, values: Record<string, unknown> = {}) => ({
  id: 500 + estatus,
  tipo_origen: "OC",
  folio: `RC-${estatus}`,
  remision: null,
  factura_referencia: null,
  fecha_recepcion: "2026-12-20T16:00:00Z",
  estatus,
  estatus_label: estatus === 6 ? "Cancelada" : "Cerrada",
  sucursal: 1,
  sucursal_nombre: "Toneles",
  almacen: 1,
  almacen_nombre: "MP",
  proveedor: 1,
  proveedor_nombre: "EDER",
  transportista: null,
  transportista_nombre: null,
  observaciones: null,
  detalles: [
    { id: 1, orden_compra_detalle: 1, producto: 9, producto_nombre: "TELA", producto_variante: null, cantidad_recibida: "10.0000", lote: null, serie: null },
  ],
  ...values,
});

export const purchaseOrder = (values: Record<string, unknown> = {}) => ({
  id: OC_ID,
  folio: "OC-77",
  estatus: 3,
  estatus_label: "Autorizada",
  tipo: "ODC",
  tipo_compra: "MP",
  tipo_compra_label: "Materia prima",
  referencia: null,
  fecha_oc: "2026-12-18",
  fecha_vencimiento: null,
  fecha_autorizacion: null,
  fecha_entrega_estimada: null,
  total_piezas: 10,
  piezas_recibidas: "0.0000",
  piezas_pendientes: "10.0000",
  progreso_pct: 0,
  saldo_cerrado: false,
  proveedor: 1,
  proveedor_nombre: "EDER",
  moneda_codigo: "MXN",
  faltantes_autorizar: null,
  pre_ordenes: [],
  pedidos: [],
  pedidos_vinculados: [],
  detalles: [],
  recepciones: [],
  documentos: [],
  ...values,
});

let script: string | undefined;

export const mountPurchaseOrderDetail = async (
  page: Page,
  order: Record<string, unknown>,
  permissions: string[] = ["R-COMPRAS-OC", "A-COMPRAS-OC", "E-COMPRAS-OC"],
) => {
  const backend = {
    order,
    /** Respuesta de `cerrar-saldo/`: escribe en la orden que se relee. */
    closed: [] as unknown[],
    /** Cualquier otra escritura, que ninguna prueba espera. */
    unexpected: [] as string[],
  };
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/purchase-orders/components/PurchaseOrderPageContent",
      "react-hot-toast",
      "@radix-ui/themes",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
      stubs: {
        "next/link": `exports.__esModule = true; exports.default = "a";`,
        "next/navigation": `
          exports.usePathname = function () { return "/"; };
          exports.useSearchParams = function () { return new URLSearchParams(); };
          exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
        `,
        // Los diálogos de otros documentos y el PDF no se prueban aquí y
        // arrastran react-pdf completo. Editar solo deja ver si se abrió.
        "@/src/features/purchase-order-receipts/components/ReceiptDetailByIdDialog": `exports.ReceiptDetailByIdDialog = function () { return null; };`,
        "@/src/features/stock-movements/components/StockMovementDetailByIdDialog": `exports.StockMovementDetailByIdDialog = function () { return null; };`,
        "@/src/features/purchase-orders/components/PurchaseOrderEditDialog": `
          exports.PurchaseOrderEditDialog = function (props) {
            return props.open ? require("react").createElement("div", { "data-testid": "editar-abierto" }) : null;
          };
        `,
        "@/src/features/purchase-orders/components/PurchaseOrderPdfButton": `exports.PurchaseOrderPdfButton = function () { return null; };`,
      },
    },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  // La animación de salida mantiene montado el diálogo que se cierra, como en la app.
  const style = `<style>@keyframes salida { to { opacity: 0 } } [data-state="closed"] { animation: salida 1.5s linear }</style>`;
  const html = `<!doctype html><html><head><meta charset="utf-8">${style}</head><body><div id="root"></div><script>window.__session = ${JSON.stringify(session(permissions))};</script>${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const reply = (body: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (path === `/compras/ordenes/${OC_ID}/cerrar-saldo/`) {
      backend.closed.push(request.postDataJSON());
      backend.order = { ...backend.order, estatus: 5, estatus_label: "Recibida", saldo_cerrado: true };
      return reply(backend.order);
    }
    if (path === `/compras/ordenes/${OC_ID}/`) return reply(backend.order);
    if (path.startsWith("/api/auth/")) return reply({});
    if (request.method() !== "GET") backend.unexpected.push(`${request.method()} ${path}`);
    if (request.resourceType() !== "document") return reply({});
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(ORIGIN);
  // Los errores primero: si la página no montó, dicen por qué.
  await expect.poll(async () => errors.length + (await page.getByRole("heading", { name: "OC-77" }).count())).toBeGreaterThan(0);
  expect(errors).toEqual([]);
  return backend;
};
