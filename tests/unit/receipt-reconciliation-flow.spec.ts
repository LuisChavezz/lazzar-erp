import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-985: el encuadre RFID ligado en Nueva Recepción, con la `ReceiptView` REAL
 * y su asistente real (`ReceiptStepManager` → `ReceiptForm`). Se sustituyen las
 * peticiones (recepciones y encuadres), la navegación de Next, la sesión (con
 * los permisos de `window.__perms`) y los toasts, que quedan en
 * `window.__toasts`. Igual que `receipt-refresh-query.spec.ts`, pero con la
 * vista entera porque el encuadre entra por `?encuadre=`.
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
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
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
  "next-auth/react": `
    exports.useSession = function () {
      return { data: { user: { role: "user", permissions: window.__perms } }, status: "authenticated" };
    };
  `,
  "react-hot-toast": `
    var record = function (kind) {
      return function (message) { window.__toasts.push(kind + ": " + message); return "t"; };
    };
    var toast = record("toast");
    toast.success = record("success");
    toast.error = record("error");
    toast.dismiss = function () {};
    exports.__esModule = true;
    exports.default = toast;
    exports.toast = toast;
    exports.Toaster = function () { return null; };
  `,
  "@/src/features/receipts/services/actions": `
    exports.getReceiptsPage = function () { return Promise.resolve({ count: 0, next: null, previous: null, results: [] }); };
    exports.getReceiptsResumen = function () {
      return Promise.resolve({ generado_en: "", pendientes: 0, completas: 0, canceladas: 0 });
    };
    exports.getReceiptsFiltros = function () { return Promise.resolve({ pedidos: [], proveedores: [] }); };
    exports.getReceiptDetail = function () { return new Promise(function () {}); };
    exports.getReceiptOnboargingData = function (params) { return window.__onboarding(params); };
    // EC-1098: el alta viaja como { key, body } (Idempotency-Key + cuerpo serializado).
    exports.createReceipt = function (submission) { return window.__create(JSON.parse(submission.body)); };
  `,
  "@/src/features/rfid-reconciliations/services/actions": `
    // EC-1099: \`window.__detailFailures\` (estatus HTTP) hace fallar las primeras lecturas.
    exports.getRfidReconciliation = function (id) {
      window.__detailRequests += 1;
      var status = window.__detailFailures.shift();
      if (status) {
        var axios = require("axios");
        var data = status === 403 ? { detail: "No tiene permiso para ver encuadres." } : "";
        return Promise.reject(new axios.AxiosError("Request failed with status code " + status, "ERR_BAD_RESPONSE",
          undefined, undefined, { status: status, statusText: "", data: data, headers: {}, config: { headers: {} } }));
      }
      return Promise.resolve(window.__reconciliation(id));
    };
    exports.getRfidReconciliationsPage = function (params) {
      window.__offerRequests.push(params);
      if (window.__offerDown) return Promise.reject(new Error("sin red"));
      var rows = window.__offers.filter(function (r) { return r.almacen === params.almacen && r.recepcion === null; });
      return Promise.resolve({ count: rows.length, next: null, previous: null, results: rows });
    };
  `,
  "@/src/features/receipts/components/ReceiptHeaderActions": noComponent("ReceiptHeaderActions"),
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function () { return {}; };
    exports.generateListPdfBlob = function () { return Promise.resolve(new Blob([])); };
  `,
};

/** OC 10 de la sucursal 1 con 5 pendientes; encuadre 39 ACEPTADO, sin recepción, en el almacén 8. */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var View = window.__modules[4].ReceiptView;
  var h = React.createElement;

  window.__toasts = [];
  window.__posts = [];
  window.__onboardingRequests = [];
  window.__offerRequests = [];
  var oc = {
    id: 10, folio: "OC-1-10", tipo_compra: "PT", estatus: 2, proveedor_id: 1, proveedor_nombre: "ACME",
    sucursal_id: 1, almacen_id: null, fecha_oc: "2026-11-30",
    detalle: [{
      id: 100, producto_id: 1, producto_nombre: "Chamarra", producto_codigo: "CH", producto_cod_proscai: null,
      producto_variante_id: null, producto_variante_sku: null, producto_variante_color: null,
      producto_variante_talla: null, cantidad_ordenada: "5", cantidad_recibida: "0", cantidad_pendiente: "5",
      descripcion: ""
    }]
  };
  var reconciliation = function (id) {
    return {
      id: id, tipo_origen: "OC", orden_compra: 10, orden_compra_folio: "OC-1-10", op: null, op_folio: null,
      recepcion: null, recepcion_folio: null, recepcion_estatus: null, empresa: 1, sucursal: 1, proveedor: 1,
      proveedor_nombre: "ACME", almacen: 8, almacen_nombre: "PRODUCTO TERMINADO", usuario: 1, usuario_nombre: "X",
      serie_codigo: "RC", fecha_recepcion: "2026-12-02T14:00:00-06:00", remision: null, factura_referencia: null,
      observaciones: null, estatus: "ACEPTADO", estatus_label: "Aceptado", activo: true,
      created_at: "2026-12-02T14:00:00-06:00", updated_at: "2026-12-02T14:00:00-06:00", aceptado_por: 1,
      aceptado_por_nombre: "X", fecha_aceptacion: "2026-12-02T14:05:00-06:00", motivo_cancelacion: "",
      fecha_cancelacion: null, cancelado_por: null, cancelado_por_nombre: null,
      total_esperado: "5", total_leido: "5", total_sin_asignar: "0", completo: true,
      resumen: { total_esperado: "5", total_leido: "5", total_sin_asignar: "0", completo: true, detalle: [] }
    };
  };
  window.__offers = [reconciliation(39)];
  window.__reconciliation = reconciliation;
  window.__onboarding = function (params) {
    window.__onboardingRequests.push(params);
    return Promise.resolve({
      user: { id: 1, email: "x" }, empresa_id: 1,
      catalogos: {
        almacenes: [
          { id_almacen: 7, codigo: "TEL", nombre: "TELAS", sucursal_id: 1, requiere_ubicacion: false,
            tipo_almacen: "MP", es_producto_terminado: false },
          { id_almacen: 8, codigo: "ALM-00", nombre: "PRODUCTO TERMINADO", sucursal_id: 1, requiere_ubicacion: false,
            tipo_almacen: "PT", es_producto_terminado: true }
        ],
        ubicaciones: [],
        series_recepcion: [{ id_serie_folio: 1, tipo_documento: "RECEPCION", serie: "RT", sucursal_id: 1 }]
      },
      busqueda: { ordenes_compra: [JSON.parse(JSON.stringify(oc))], ordenes_produccion: [], salidas_maquila: [] }
    });
  };
  // El primer alta responde lo que diga window.__createError (si hay); después, 200.
  window.__create = function (payload) {
    window.__posts.push(payload);
    // EC-1098: el primer alta puede quedarse sin respuesta (\`window.__loseFirst\`).
    if (window.__loseFirst) {
      window.__loseFirst = false;
      var lost = new Error("Network Error");
      lost.isAxiosError = true;
      return Promise.reject(lost);
    }
    if (window.__createError) {
      var data = window.__createError;
      window.__createError = null;
      // Otra pestaña ya lo ligó: deja de ofrecerse.
      window.__offers = window.__offers.map(function (r) { return Object.assign({}, r, { recepcion: 99 }); });
      var error = new Error("400");
      error.isAxiosError = true;
      error.response = { status: 400, data: data };
      return Promise.reject(error);
    }
    return Promise.resolve({ recepcion: { id: 500, folio: "RC-500" }, detalle: [] });
  };
  var client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null, h(Query.QueryClientProvider, { client: client }, h(View))));
`;

interface Payload {
  recepcion: Record<string, unknown>;
}

interface HarnessWindow {
  __toasts: string[];
  __posts: Payload[];
  __onboardingRequests: Record<string, unknown>[];
  __offerRequests: Record<string, unknown>[];
  __detailRequests: number;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (
  page: Page,
  {
    perms = ["R-WMS-RECEPCIONES", "C-WMS-RECEPCIONES"],
    offerDown = false,
    createError = null as unknown,
    loseFirst = false,
    detailFailures = [] as number[],
  } = {},
) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@radix-ui/themes",
      "@/src/features/receipts/components/ReceiptView",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const setup = `window.__perms = ${JSON.stringify(perms)}; window.__offerDown = ${offerDown}; window.__createError = ${JSON.stringify(createError)}; window.__loseFirst = ${loseFirst}; window.__detailFailures = ${JSON.stringify(detailFailures)}; window.__detailRequests = 0;`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(setup)}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${ORIGIN}/wms/receipts?tab=pendientes&encuadre=39`);
  expect(errors).toEqual([]);
};

const harness = <T>(page: Page, read: (w: HarnessWindow) => T) =>
  page.evaluate((code) => {
    return new Function("w", `return (${code})(w);`)(window);
  }, read.toString()) as Promise<T>;

const almacen = (page: Page) => page.locator("select[name=almacen]");
const radio = (page: Page, name: string | RegExp) => page.getByRole("radio", { name });
const submit = async (page: Page) => {
  // Sin serie propuesta (EC-1124): se elige RT.
  await page.getByRole("button", { name: "RT", exact: true }).click();
  await page.getByRole("button", { name: "Recibir todo" }).click();
  await page.getByRole("button", { name: "Registrar Recepción" }).click();
};

test("?encuadre= abre el paso 2 con la orden, el encuadre ligado y el almacén fijo; al cerrar sale de la URL", async ({ page }) => {
  await open(page);
  await expect(almacen(page)).toHaveValue("8");
  await expect(almacen(page)).toBeDisabled();
  await expect(radio(page, /Encuadre #39/)).toHaveAttribute("aria-checked", "true");
  expect(await harness(page, (w) => w.__onboardingRequests)).toContainEqual(
    expect.objectContaining({ ordenCompraId: 10 }),
  );

  await page.getByRole("button", { name: "Cerrar" }).last().click();
  await expect.poll(() => page.evaluate(() => location.search)).toBe("?tab=pendientes");
  await expect(almacen(page)).toHaveCount(0);
});

test("un 400 en encuadre_rfid: aviso en el bloque, sin toast, el formulario intacto y sin el encuadre", async ({ page }) => {
  await open(page, { createError: { encuadre_rfid: ["El encuadre ya está ligado a otra recepción."] } });
  await expect(radio(page, /Encuadre #39/)).toHaveAttribute("aria-checked", "true");
  await page.getByPlaceholder("Número de remisión").fill("R-77");
  const offersBefore = (await harness(page, (w) => w.__offerRequests)).length;

  await submit(page);

  await expect(page.getByRole("alert").filter({ hasText: "ya está ligado a otra recepción" })).toBeVisible();
  const posts = await harness(page, (w) => w.__posts);
  expect(posts).toHaveLength(1);
  expect(posts[0].recepcion.encuadre_rfid).toBe(39);
  expect(await harness(page, (w) => w.__toasts)).toEqual([]);
  await expect(page.getByPlaceholder("Número de remisión")).toHaveValue("R-77");
  // Sin el encuadre: ya no se ofrece (lo ligó otra pestaña). La OC es de
  // producto terminado: el almacén sigue fijo en el ALM-00 y dice por qué (EC-1124).
  await expect(radio(page, /Encuadre #39/)).toHaveCount(0);
  await expect(almacen(page)).toHaveValue("8");
  await expect(almacen(page)).toBeDisabled();
  await expect(page.getByText("Las compras de producto terminado solo se reciben en PRODUCTO TERMINADO.")).toBeVisible();
  expect((await harness(page, (w) => w.__offerRequests)).length).toBeGreaterThan(offersBefore);
});

test("respuesta perdida y 400 en encuadre_rfid al reintentar: solo el bloque, sin toast (EC-1098)", async ({ page }) => {
  await open(page, { loseFirst: true, createError: { encuadre_rfid: ["El encuadre ya está ligado a otra recepción."] } });
  await expect(radio(page, /Encuadre #39/)).toHaveAttribute("aria-checked", "true");
  await submit(page);

  const retry = page.getByRole("button", { name: "Reintentar envío" });
  await expect(retry).toBeVisible();
  // Mientras tanto, solo lectura: el reenvío manda lo ENVIADO.
  await expect(page.getByPlaceholder("Número de remisión")).toBeDisabled();
  const toastsBefore = await harness(page, (w) => w.__toasts);

  await retry.click();

  await expect(page.getByRole("alert").filter({ hasText: "ya está ligado a otra recepción" })).toBeVisible();
  await expect(retry).toHaveCount(0);
  expect(await harness(page, (w) => w.__toasts)).toEqual(toastsBefore);
  // Se suelta: el formulario vuelve a ser editable.
  await expect(page.getByPlaceholder("Número de remisión")).toBeEnabled();
  await expect(radio(page, /Encuadre #39/)).toHaveCount(0);
});

test("si la búsqueda de encuadres falla, el de entrada sigue ligado y viaja en el alta", async ({ page }) => {
  await open(page, { offerDown: true });
  await expect(page.getByRole("alert").filter({ hasText: "No se pudieron buscar otros encuadres" })).toBeVisible();
  await expect(almacen(page)).toHaveValue("8");
  await expect(almacen(page)).toBeDisabled();

  await submit(page);

  await expect.poll(() => harness(page, (w) => w.__posts.length)).toBe(1);
  expect((await harness(page, (w) => w.__posts))[0].recepcion.encuadre_rfid).toBe(39);
});

test("sin permiso de alta, ?encuadre= sale de la URL con un aviso y no abre nada", async ({ page }) => {
  await open(page, { perms: ["R-WMS-RECEPCIONES"] });
  await expect.poll(() => page.evaluate(() => location.search)).toBe("?tab=pendientes");
  expect(await harness(page, (w) => w.__toasts)).toEqual(["error: No tienes permiso para registrar recepciones."]);
  await expect(almacen(page)).toHaveCount(0);
});

// EC-1099: si la carga del encuadre de entrada falla, "Reintentar" solo para lo reintentable.
test("un 503 al cargar el encuadre de entrada: aviso con Reintentar, que lo relee y abre el paso 2", async ({ page }) => {
  // El primer intento y el reintento automático fallan.
  await open(page, { detailFailures: [503, 503] });
  const alert = page.getByRole("alert").filter({ hasText: "O elige la orden para recibir sin él." });
  await expect(alert).toHaveText(
    "No se pudo cargar el encuadre #39. El servidor no pudo completar la solicitud. Intenta de nuevo. O elige la orden para recibir sin él.Reintentar",
  );
  expect(await harness(page, (w) => w.__detailRequests)).toBe(2);

  await alert.getByRole("button", { name: "Reintentar" }).click();

  await expect(almacen(page)).toHaveValue("8");
  await expect(radio(page, /Encuadre #39/)).toHaveAttribute("aria-checked", "true");
  expect(await harness(page, (w) => w.__detailRequests)).toBe(3);
});

test("un 403 al cargar el encuadre de entrada: el motivo del backend, sin Reintentar y pedido una sola vez", async ({ page }) => {
  await open(page, { detailFailures: [403] });
  const alert = page.getByRole("alert").filter({ hasText: "O elige la orden para recibir sin él." });
  await expect(alert).toHaveText(
    "No se pudo cargar el encuadre #39. No tiene permiso para ver encuadres. O elige la orden para recibir sin él.",
  );
  await expect(alert.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  expect(await harness(page, (w) => w.__detailRequests)).toBe(1);
});
