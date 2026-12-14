import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";
import { session } from "./support/session";

/**
 * EC-991: cómo se conectan las consultas de Recepciones de WMS. Monta en
 * Chromium la `ReceiptView` REAL con sus hooks, la tabla y el diálogo de detalle
 * reales. Solo se sustituyen las peticiones, la navegación de Next y lo que no
 * se prueba aquí (el alta, el cuerpo y las acciones del detalle, y el PDF).
 */

const noComponent = (name: string) => `exports.${name} = function () { return null; };`;

const STUBS = {
  "next/link": `
    var React = require("react");
    exports.__esModule = true;
    exports.default = function (props) { return React.createElement("a", props); };
  `,
  // La URL es la del navegador; `replaceState` avisa, como en Next.
  "next/navigation": `
    var React = require("react");
    var listeners = new Set();
    var replace = history.replaceState.bind(history);
    history.replaceState = function () {
      replace.apply(null, arguments);
      listeners.forEach(function (listener) { listener(); });
    };
    var last = { search: null, params: null };
    exports.usePathname = function () { return location.pathname; };
    exports.useSearchParams = function () {
      return React.useSyncExternalStore(
        function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; },
        function () {
          if (last.search !== location.search) {
            last = { search: location.search, params: new URLSearchParams(location.search) };
          }
          return last.params;
        }
      );
    };
  `,
  "@/src/features/receipts/services/actions": `
    exports.getReceiptsPage = function (params) { return window.__request("lista " + params.estatus); };
    exports.getReceiptsResumen = function () { return window.__request("resumen"); };
    exports.getReceiptsFiltros = function () { return window.__request("filtros"); };
    exports.getReceiptDetail = function (id) { return window.__request("detalle " + id); };
  `,
  "@/src/features/receipts/components/ReceiptStepManager": noComponent("ReceiptStepManager"),
  "@/src/features/receipts/components/ReceiptHeaderActions": noComponent("ReceiptHeaderActions"),
  "@/src/features/receipts/components/ReceiptDetailShell": `
    exports.ReceiptDetailShell = function (props) { return "Contenido de " + props.receipt.folio; };
  `,
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function () { return {}; };
    exports.generateListPdfBlob = function () { return Promise.resolve(new Blob([])); };
  `,
};

/**
 * Permisos de la sesión del harness (`session`, de `support/session`).
 * Abrir Recepciones exige `R-WMS-RECEPCIONES`; el folio del pedido solo enlaza
 * si además se puede abrir `/orders/[id]` (`PedidoFolioLink` → `useRouteAccess`
 * → la regla `/orders` de `routePermissions`, que acepta `R-WMS-PEDIDOS`).
 * Ningún caso da `C-WMS-RECEPCIONES`: el alta queda sin permiso, como antes.
 */
const RECEIPTS_PERMISSION = "R-WMS-RECEPCIONES";
const ORDERS_PERMISSION = "R-WMS-PEDIDOS";

/**
 * Backend simulado con los estatus de `window.__db` (id → estatus). Con
 * `window.__down` todas las peticiones fallan. La sesión es `window.__session`.
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Theme = window.__modules[4].Theme;
  var View = window.__modules[5].ReceiptView;
  var h = React.createElement;

  window.__db = { 1: 4, 2: 4, 3: 5 };
  window.__requests = [];
  var row = function (id) {
    return {
      id: Number(id), folio: "RC-" + id, estatus: window.__db[id], tipo_origen: "OC", orden_compra_folio: "OC-" + id,
      fecha_recepcion: "2026-11-26T14:25:00-06:00", almacen_nombre: "TELAS", proveedor_nombre: "ACME",
      pedidos: [{ id: 90 + Number(id), folio: "P-" + id }], piezas_recibidas: 1, renglones: 1
    };
  };
  var withEstatus = function (list) {
    return Object.keys(window.__db).filter(function (id) { return list.indexOf(window.__db[id]) >= 0; }).map(row);
  };
  window.__request = function (name) {
    window.__requests.push(name);
    if (window.__down) return Promise.reject(new Error("sin red"));
    var answer;
    if (name === "resumen") {
      answer = {
        generado_en: "", pendientes: withEstatus([1, 3, 4]).length,
        completas: withEstatus([2, 5]).length, canceladas: withEstatus([6]).length
      };
    } else if (name === "filtros") {
      answer = { pedidos: [{ id: 91, folio: "P-1" }], proveedores: [] };
    } else if (name.indexOf("detalle ") === 0) {
      answer = row(name.slice(8));
    } else {
      var rows = withEstatus(name.slice(6).split(",").map(Number));
      answer = { count: rows.length, next: null, previous: null, results: rows };
    }
    return Promise.resolve(answer);
  };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: window.__session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(View)))));
`;

interface HarnessWindow {
  __db: Record<number, number>;
  __down: boolean;
  __requests: string[];
  __client: {
    invalidateQueries: (filters: { queryKey: unknown[] }) => Promise<void>;
  };
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (
  page: Page,
  { search = "", down = false, permissions = [RECEIPTS_PERMISSION, ORDERS_PERMISSION] } = {},
) => {
  const sessionJson = JSON.stringify(session(permissions));
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@radix-ui/themes",
      "@/src/features/receipts/components/ReceiptView",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  // Una animación de salida larga (en el diálogo y en su fondo, que lo contiene)
  // deja revisarlo mientras se cierra.
  const style = `<style>
    @keyframes salida { to { opacity: 0.5; } }
    [data-state="closed"] { animation: salida 60s; }
  </style>`;
  const html = `<!doctype html><html><head><meta charset="utf-8">${style}</head><body><div id="root"></div>${inline(
    `window.__down = ${down}; window.__session = ${sessionJson};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  // Si next-auth relee la sesión, recibe la misma que el harness; el resto de
  // `/api/auth/*` (csrf, providers, _log) responde vacío, como antes.
  await page.route(`${ORIGIN}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/api/auth/session")
      return route.fulfill({ status: 200, contentType: "application/json", body: sessionJson });
    if (pathname.startsWith("/api/auth/"))
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/wms/receipts${search}`);
  expect(loadErrors).toEqual([]);
};

const requests = (page: Page) =>
  page.evaluate(() => [...(window as unknown as HarnessWindow).__requests].sort());
const forgetRequests = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as HarnessWindow).__requests = [];
  });
/** Otra persona cambia el estatus de una recepción. */
const setEstatus = (page: Page, id: number, estatus: number) =>
  page.evaluate(
    ([key, value]) => {
      (window as unknown as HarnessWindow).__db[key] = value;
    },
    [id, estatus],
  );

const tab = (page: Page, name: string) => page.getByRole("tab", { name });
const folio = (page: Page, text: string) => page.getByRole("button", { name: `Ver detalle ${text}` });
const refresh = (page: Page) => page.getByRole("button", { name: /actualizar/i }).first();

test("«Actualizar datos» pide solo lo visible y deja viejas las otras pestañas", async ({ page }) => {
  await open(page);
  await expect(folio(page, "RC-2")).toBeVisible();
  // Deja Completas en caché y vuelve.
  await tab(page, "Completas").click();
  await expect(folio(page, "RC-3")).toBeVisible();
  await tab(page, "Pendientes").click();
  await expect(folio(page, "RC-2")).toBeVisible();
  await expect.poll(() => requests(page)).toContain("lista 2,5");

  await setEstatus(page, 2, 5);
  await forgetRequests(page);
  await refresh(page).click();
  await expect(tab(page, "Completas")).toContainText("2");
  await expect(folio(page, "RC-2")).toHaveCount(0);
  expect(await requests(page)).toEqual(["filtros", "lista 1,3,4", "resumen"]);

  await tab(page, "Completas").click();
  await expect(folio(page, "RC-2")).toBeVisible();
});

test("al cambiar de pestaña, el contador y la tabla coinciden, también con la lista en caché", async ({ page }) => {
  await open(page);
  await expect(folio(page, "RC-2")).toBeVisible();

  // Primera visita: el contador ya tenía un valor anterior.
  await setEstatus(page, 2, 5);
  await tab(page, "Completas").click();
  await expect(folio(page, "RC-2")).toBeVisible();
  await expect(tab(page, "Completas")).toContainText("2");

  // Segunda visita, con la lista en caché.
  await tab(page, "Canceladas").click();
  await expect(tab(page, "Canceladas")).toContainText("0");
  await setEstatus(page, 1, 5);
  await forgetRequests(page);
  await tab(page, "Completas").click();
  await expect(tab(page, "Completas")).toContainText("3");
  await expect(folio(page, "RC-1")).toBeVisible();
  expect(await requests(page)).toEqual(["lista 2,5", "resumen"]);

  // Elegir la pestaña en la que ya se está no pide nada.
  await forgetRequests(page);
  await tab(page, "Completas").click();
  expect(await requests(page)).toEqual([]);
});

test("«Reintentar» recupera la tabla, los contadores y las opciones de los filtros", async ({ page }) => {
  await open(page, { down: true });
  const retry = page.getByRole("button", { name: "Reintentar" });
  await expect(retry).toBeVisible();
  await expect(tab(page, "Pendientes")).toContainText("—");

  await page.evaluate(() => {
    (window as unknown as HarnessWindow).__down = false;
  });
  await forgetRequests(page);
  await retry.click();
  await expect(folio(page, "RC-1")).toBeVisible();
  await expect(tab(page, "Pendientes")).toContainText("2");
  expect(await requests(page)).toEqual(["filtros", "lista 1,3,4", "resumen"]);

  await page.getByRole("button", { name: "Filtrar por pedido" }).click();
  await expect(page.getByRole("menuitemradio", { name: "P-1" })).toBeVisible();
});

test("el detalle conserva su contenido mientras se cierra y no consulta cerrado; al reabrir se relee", async ({
  page,
}) => {
  await open(page);
  await folio(page, "RC-1").click();
  await expect(page.locator('[role="dialog"][data-state="open"]')).toContainText("Contenido de RC-1");

  await page.keyboard.press("Escape");
  const closing = page.locator('[role="dialog"][data-state="closed"]');
  await expect(closing).toContainText("RC-1");
  await expect(closing).toContainText("Contenido de RC-1");
  await expect(closing).not.toContainText("Cargando");

  // Cerrado no se relee, aunque se invalide.
  await forgetRequests(page);
  await page.evaluate(() =>
    (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["receipt-detail"] }),
  );
  expect(await requests(page)).toEqual([]);

  // Mientras el diálogo se cierra, la tabla sigue cubierta y con `aria-hidden`.
  await page
    .getByRole("button", { name: "Ver detalle RC-1", includeHidden: true })
    .dispatchEvent("click");
  await expect.poll(() => requests(page)).toEqual(["detalle 1"]);
});

test("el enlace al pedido lleva la vista actual, ya validada", async ({ page }) => {
  await open(page, { search: "?tab=completas&co_estatus=5&co_ordering=-folio&co_estatus_x=1&redirect=//evil.test" });
  const link = page.getByRole("link", { name: "P-3" });
  await expect(link).toBeVisible();
  const href = new URL((await link.getAttribute("href"))!, ORIGIN);
  expect(href.pathname).toBe("/orders/93");
  expect(Object.fromEntries(href.searchParams)).toEqual({
    from: "receipts",
    lista: "tab=completas&co_estatus=5&co_ordering=-folio",
  });

  // Sin nada que conservar, el enlace es el de siempre.
  await page.goto(`${ORIGIN}/wms/receipts`);
  await expect(page.getByRole("link", { name: "P-1" })).toHaveAttribute("href", "/orders/91?from=receipts");
});

test("sin permiso para abrir el pedido, su folio es texto y no enlace", async ({ page }) => {
  await open(page, { search: "?tab=completas", permissions: [RECEIPTS_PERMISSION] });
  const cell = page.getByRole("cell", { name: "P-3", exact: true });
  const pedido = cell.getByText("P-3", { exact: true });
  // Mientras la sesión carga, `PedidoFolioLink` también es texto (con
  // `aria-busy`): se espera el estado resuelto antes de afirmar que no enlaza.
  await expect(pedido).not.toHaveAttribute("aria-busy", "true");
  await expect(pedido).toHaveJSProperty("tagName", "SPAN");
  await expect(cell.locator("a")).toHaveCount(0);
});
