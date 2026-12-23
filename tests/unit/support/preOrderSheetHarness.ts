import { expect, type Page } from "@playwright/test";
import { bundleForBrowser } from "./browserBundle";
import { session } from "./session";

/**
 * Monta la hoja REAL de la pre-orden (`PreOrderSheet`) en Chromium, con su
 * cliente HTTP y TanStack Query. Solo se simula la red.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;
export const PRE_ORDER_ID = 40;

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Sheet = window.__modules[4].PreOrderSheet;
  var Theme = window.__modules[5].Theme;
  var h = React.createElement;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: window.__session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client },
        h(Theme, null, h(Sheet, { preOrderId: ${PRE_ORDER_ID} })))));
`;

/** Detalle de `GET /produccion/pre-ordenes/{id}/`, con lo que la hoja lee. */
export const preOrder = (values: Record<string, unknown> = {}) => ({
  id: PRE_ORDER_ID,
  origen: "pedido",
  referencia: "P-1",
  pedido: 1,
  pedido_folio: "P-1",
  pedidos_vinculados: [],
  estatus: "en_compra",
  estatus_display: "En compra",
  op: null,
  op_folio: null,
  op_estatus: null,
  op_estatus_display: null,
  piezas_total: 10,
  tallas_total: 1,
  fecha_compromiso: "2026-12-30",
  fecha_estimada_material: null,
  dias_en_estatus: 1,
  regreso: null,
  semaforo: "amarillo",
  detalles: [],
  materiales: [],
  necesidades: [],
  ordenes_compra: [],
  ...values,
});

let script: string | undefined;

export const mountPreOrderSheet = async (
  page: Page,
  data: Record<string, unknown>,
  { css = "", dark = false }: { css?: string; dark?: boolean } = {},
) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/pre-orders/components/PreOrderSheet",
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
      },
    },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html class="${dark ? "dark" : ""}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style></head><body><div id="root"></div><script>window.__session = ${JSON.stringify(session(["R-COMPRAS-OC", "R-PRODUCCION-OP"]))};</script>${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname.replace("/api/v1", "");
    // Los demás endpoints que monta la hoja (maquileros del diálogo de OP) son listas.
    const body = path === `/produccion/pre-ordenes/${PRE_ORDER_ID}/` ? data : [];
    if (route.request().resourceType() !== "document") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(ORIGIN);
  // Los errores primero: si la hoja no montó, dicen por qué.
  await expect.poll(async () => errors.length + (await page.getByText(/^Órdenes de compra \(/).count())).toBeGreaterThan(0);
  expect(errors).toEqual([]);
};
