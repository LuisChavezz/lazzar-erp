import { expect, test, type Page } from "@playwright/test";
import { resolveBack } from "@/src/features/orders/components/PedidoDetailContent";
import { bundleForBrowser } from "./support/browserBundle";
import { qualityPendingCreatedMessage } from "@/src/features/quality-inspections/hooks/useCreateQualityInspection";
import type { CreateQualityInspectionResponse } from "@/src/features/quality-inspections/interfaces/quality-inspection.interface";

/**
 * EC-995: qué pide Calidad y cuándo. Monta en Chromium la
 * `QualityInspectionView` REAL con sus hooks, tablas y diálogos reales. Solo se
 * sustituyen las peticiones, la navegación de Next y lo que no se prueba aquí
 * (la devolución a proveedor y el PDF).
 */

const STUBS = {
  "next/link": `
    var React = require("react");
    exports.__esModule = true;
    exports.default = React.forwardRef(function (props, ref) {
      return React.createElement("a", Object.assign({}, props, { ref: ref }));
    });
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
  "@/src/features/quality-inspections/services/actions": `
    exports.getQualityInspectionOnboarding = function () { return window.__request("onboarding"); };
    exports.getQualityInspectionsPage = function (params) { return window.__request("lista", params); };
    exports.getQualityInspectionsFiltros = function (params) { return window.__request("filtros", params); };
    exports.getQualityInspectionsResumen = function () { return window.__request("resumen"); };
    exports.createQualityInspection = function (submission) {
      window.__altas = (window.__altas || []).concat([{ key: submission.key, body: submission.body }]);
      window.__altaPayload = JSON.parse(submission.body);
      if (window.__lose && window.__lose.alta) {
        window.__lose.alta -= 1;
        return Promise.reject({ isAxiosError: true, message: "Network Error" });
      }
      return window.__request("alta");
    };
    exports.revertQualityInspection = function () { return window.__request("revertir"); };
  `,
  "@/src/features/receipts/services/actions": `
    exports.getReceiptDetail = function (id) { return window.__request("detalle " + id); };
  `,
  "@/src/features/supplier-returns/components/SupplierReturnCreateDialog":
    "exports.SupplierReturnCreateDialog = function () { return null; };",
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function () { return {}; };
    exports.generateListPdfBlob = function () { return Promise.resolve(new Blob([])); };
  `,
};

/**
 * Backend simulado: `window.__pending` (ids de recepción En calidad) y
 * `window.__done` (inspecciones). `window.__fail` hace fallar una petición por
 * nombre con un 400; `window.__down`, todas.
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Theme = window.__modules[4].Theme;
  var View = window.__modules[5].QualityInspectionView;
  var h = React.createElement;

  var line = function (id, extra) {
    return Object.assign({
      id: id, producto_nombre: "CAMISA", producto_variante: 70 + id, producto_variante_sku: "SKU-" + id,
      producto_variante_talla: "CH", producto_variante_color: "AZUL MARINO", cantidad_recibida: "3.0000"
    }, extra);
  };
  var inspection = function (id, extra) {
    return Object.assign({
      id: id, recepcion: 40 + id, recepcion_folio: "RC-" + (40 + id), tipo_origen: "OP", origen_folio: "SM-00005",
      proveedor_nombre: null, almacen_nombre: "TELAS", recepcion_estatus: 5, orden_compra: null,
      pedidos: [{ id: 90, folio: "P-90" }, { id: 91, folio: "P-91" }], inspector: 5, inspector_nombre: "Ana Ruiz",
      fecha: "2026-11-30", estado: "aprobada", estado_label: "Aprobada", observaciones: null,
      detalles: [{ id: id, recepcion_detalle: id, producto_nombre: "CAMISA", cantidad_inspeccionada: "3.00",
        cantidad_aprobada: "3.00", cantidad_rechazada: "0.00", resultado: "liberado", motivo_rechazo: null }]
    }, extra);
  };
  window.__inspection = inspection;
  window.__pending = [50, 51];
  window.__done = [inspection(7), inspection(8)];
  window.__fail = {};
  window.__hold = window.__hold || {};
  window.__held = [];
  window.__requests = [];
  window.__request = function (name, params) {
    window.__requests.push(params ? name + " " + JSON.stringify(params) : name);
    if (window.__down) return Promise.reject(new Error("sin red"));
    // Una petición retenida responde con lo que se le dé en release.
    if (window.__hold && window.__hold[name]) {
      return new Promise(function (resolve) { window.__held.push({ name: name, resolve: resolve }); });
    }
    if (window.__fail[name]) {
      return Promise.reject({ isAxiosError: true, response: { status: 400, data: window.__fail[name] } });
    }
    if (name === "onboarding") {
      return Promise.resolve({
        empresa_id: 1,
        inspectores: [{ id: 5, numero_empleado: null, nombre: "Ana", apellido_paterno: "Ruiz" }],
        recepciones_pendientes: window.__pending.map(function (id) {
          return {
            id: id, folio: "RC-" + id, tipo_origen: "OP", origen_folio: "SM-1", proveedor_nombre: null,
            almacen_id: 1, almacen_nombre: "ALMACEN PT", fecha_recepcion: "2026-11-30T10:00:00-06:00",
            pedidos: [{ id: 90, folio: "P-90" }],
            // El renglón 3 no viene en el detalle de la recepción.
            detalle: [1, 2, 3].map(function (n) {
              return { id: n, producto_id: 1, producto_nombre: "CAMISA", cantidad_recibida: "3.0000" };
            })
          };
        })
      });
    }
    if (name === "resumen") return Promise.resolve({ generado_en: "", inspeccionadas: window.__done.length });
    if (name === "filtros") {
      // Con una búsqueda sin coincidencias, filtros/ no trae ninguna opción.
      if (params.search === "NADA") {
        return Promise.resolve({ pedidos: [], tipos_origen: [], proveedores: [], estados: [], inspectores: [] });
      }
      return Promise.resolve({
        pedidos: [{ id: 90, folio: "P-90" }], tipos_origen: ["OP"], proveedores: [],
        estados: Array.from(new Set(window.__done.map(function (i) { return i.estado; }))),
        inspectores: [
          { id: 5, nombre: "Ana Ruiz", numero_empleado: "E-5" }, { id: 6, nombre: "Ana Ruiz", numero_empleado: null }
        ]
      });
    }
    if (name === "lista") {
      var rows = window.__done.filter(function (i) { return !params.estado || i.estado === params.estado; });
      return Promise.resolve({ count: rows.length, next: null, previous: null, results: rows });
    }
    if (name.indexOf("detalle ") === 0) {
      // El renglón 2 es una muestra: sin producto_variante, con talla y color.
      return Promise.resolve({
        id: Number(name.slice(8)), estatus: 4, almacen_nombre: "ALMACEN PT",
        detalles: [line(1), line(2, { producto_variante: null, producto_variante_color: "ROJO" })]
      });
    }
    if (name === "alta") {
      var created = inspection(9, { recepcion: 50, recepcion_folio: "RC-50" });
      window.__pending = window.__pending.filter(function (id) { return id !== 50; });
      window.__done = [created].concat(window.__done);
      return Promise.resolve({ calidad_inspeccion: created, movimiento_id: 1, movimiento_inventario_id: 1 });
    }
    var reverted = Object.assign({}, window.__done[0], {
      estado: "anulada", estado_label: "Anulada", recepcion_estatus: 4
    });
    window.__done = [reverted].concat(window.__done.slice(1));
    return Promise.resolve({
      calidad_inspeccion: reverted, recepcion_estatus: 4, orden_compra_estatus: null,
      movimiento_id: 1, movimiento_inventario_id: 1
    });
  };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: window.__user };
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(View)))));
`;

interface HarnessWindow {
  __done: Record<string, unknown>[];
  __pending: number[];
  __fail: Record<string, unknown>;
  __down: boolean;
  __hold: Record<string, boolean>;
  __held: { name: string; resolve: (value: unknown) => void }[];
  __requests: string[];
  __client: { getQueryState: (key: unknown[]) => { isInvalidated: boolean; status: string } | undefined };
}

const ORIGIN = "http://harness.test";
const ADMIN = { id: "1", role: "admin", permissions: [] as string[] };
let script: string | undefined;

const open = async (page: Page, { search = "", down = false, user = ADMIN, hold = {} } = {}) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@radix-ui/themes",
      "@/src/features/quality-inspections/components/QualityInspectionView",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__down = ${down}; window.__user = ${JSON.stringify(user)}; window.__hold = ${JSON.stringify(hold)};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/wms/quality-inspections${search}`);
  expect(loadErrors).toEqual([]);
};

const requests = (page: Page) =>
  page.evaluate(() => [...(window as unknown as HarnessWindow).__requests].sort());
const forgetRequests = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as HarnessWindow).__requests = [];
  });
const isInvalidated = (page: Page, key: unknown[]) =>
  page.evaluate(
    (queryKey) => (window as unknown as HarnessWindow).__client.getQueryState(queryKey)?.isInvalidated,
    key,
  );

const tab = (page: Page, name: string) => page.getByRole("tab", { name });
const button = (page: Page, name: string) => page.getByRole("button", { name });
const row = (page: Page, folio: string) => page.getByRole("button", { name: folio, includeHidden: true });

const LISTA = 'lista {"ordering":"-fecha,-id","limit":20,"offset":0}';

/** Retiene (o deja pasar) las siguientes peticiones `name`. */
const hold = (page: Page, name: string, held: boolean) =>
  page.evaluate(
    ([key, value]) => {
      (window as unknown as HarnessWindow).__hold[key as string] = value as boolean;
    },
    [name, held],
  );
/** Responde la petición `name` retenida más antigua. */
const release = (page: Page, name: string, value: unknown) =>
  page.evaluate(
    ([key, answer]) => {
      const { __held: held } = window as unknown as HarnessWindow;
      const index = held.findIndex((request) => request.name === key);
      held.splice(index, 1)[0].resolve(answer);
    },
    [name, value] as const,
  );
const resumen = (inspeccionadas: number) => ({ generado_en: "", inspeccionadas });

/** Abre RC-50, aprueba todo y registra. */
const inspect = async (page: Page) => {
  await row(page, "RC-50").click();
  await button(page, "Aprobar todo (liberado)").click();
  await page.getByLabel("Inspector").selectOption("5");
  await forgetRequests(page);
  await button(page, "Registrar").last().click();
};

/** Abre la inspección `folio` y confirma su reversa. */
const revert = async (page: Page, folio: string) => {
  await row(page, folio).click();
  await button(page, "Revertir calidad").click();
  const dialog = page.getByRole("dialog").filter({ hasText: "saldrá del almacén" }).last();
  await dialog.getByRole("textbox").fill("Liberada por error");
  await forgetRequests(page);
  await dialog.getByRole("button", { name: "Revertir calidad" }).click();
};

test("al abrir pide el onboarding y el contador; el historial, solo con su pestaña abierta", async ({ page }) => {
  await open(page);
  await expect(row(page, "RC-50")).toBeVisible();
  await expect(tab(page, "Por inspeccionar")).toContainText("2");
  await expect(tab(page, "Inspeccionadas")).toContainText("2");
  expect(await requests(page)).toEqual(["onboarding", "resumen"]);

  await forgetRequests(page);
  await tab(page, "Inspeccionadas").click();
  await expect(row(page, "RC-47")).toBeVisible();
  await expect(page).toHaveURL(/\?tab=inspeccionadas$/);
  expect(await requests(page)).toEqual(["filtros {}", LISTA, "resumen"]);

  // De vuelta no se pide nada.
  await forgetRequests(page);
  await tab(page, "Por inspeccionar").click();
  await expect(row(page, "RC-50")).toBeVisible();
  expect(await requests(page)).toEqual([]);
});

test("un filtro vuelve a pedir la lista y las opciones; el contador sigue siendo el total", async ({ page }) => {
  await open(page, { search: "?tab=inspeccionadas" });
  await expect(row(page, "RC-47")).toBeVisible();
  await expect(tab(page, "Inspeccionadas")).toContainText("2");

  await forgetRequests(page);
  await button(page, "Filtrar por pedido").click();
  await page.getByRole("menuitemradio", { name: "Sin pedido" }).click();
  await expect
    .poll(() => requests(page))
    .toEqual([
      'filtros {"con_pedido":"false"}',
      'lista {"ordering":"-fecha,-id","limit":20,"offset":0,"con_pedido":"false"}',
    ]);

  // Las etiquetas son las del front; dos inspectores con el mismo nombre se distinguen.
  await button(page, "Filtrar por resultado").click();
  await expect(page.getByRole("menuitemradio", { name: "Aprobada" })).toBeVisible();
  await button(page, "Filtrar por inspector").click();
  await expect(page.getByRole("menuitemradio", { name: "Ana Ruiz (E-5)" })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: "Ana Ruiz (#6)" })).toBeVisible();
});

test.describe("el filtro activo se ve aunque filtros/ no lo traiga", () => {
  const expectActive = async (page: Page, label: string, option: string) => {
    const icon = button(page, `Filtrar por ${label} (filtro activo: ${option})`);
    await expect(icon).toBeVisible();
    await icon.click();
    await expect(page.getByRole("menuitemradio", { name: option, exact: true })).toBeChecked();
    await icon.click();
  };

  test("al abrir o recargar: etiqueta de los códigos y #id de los catálogos", async ({ page }) => {
    const search =
      "?tab=inspeccionadas&estado=anulada&tipo_origen=OC&inspector=5&pedido=sin_pedido&proveedor=8&search=NADA";
    await open(page, { search });
    for (let visit = 0; visit < 2; visit++) {
      await expect.poll(() => requests(page)).toHaveLength(4);
      await expectActive(page, "resultado", "Anulada");
      await expectActive(page, "tipo de origen", "Orden de compra");
      await expectActive(page, "inspector", "#5");
      await expectActive(page, "proveedor", "#8");
      await expectActive(page, "pedido", "Sin pedido");
      if (visit === 0) await page.reload();
    }
  });

  test("conserva el nombre del inspector al buscar y al cambiar de pestaña", async ({ page }) => {
    await open(page, { search: "?tab=inspeccionadas" });
    await button(page, "Filtrar por inspector").click();
    await page.getByRole("menuitemradio", { name: "Ana Ruiz (E-5)" }).click();
    const input = page.getByPlaceholder(/Pedido, folio/);
    await input.fill("NADA");
    await input.press("Enter");
    await expect.poll(() => requests(page)).toContain('filtros {"inspector":"5","search":"NADA"}');
    await expectActive(page, "inspector", "Ana Ruiz (E-5)");

    await tab(page, "Por inspeccionar").click();
    await expect(row(page, "RC-50")).toBeVisible();
    await tab(page, "Inspeccionadas").click();
    await expectActive(page, "inspector", "Ana Ruiz (E-5)");

    // "Todos" lo quita.
    await button(page, "Filtrar por inspector (filtro activo: Ana Ruiz (E-5))").click();
    await page.getByRole("menuitemradio", { name: "Todos" }).click();
    await expect(page).not.toHaveURL(/inspector=/);
    await expect(page.getByRole("button", { name: "Filtrar por inspector", exact: true })).toBeVisible();
  });
});

test("inspeccionar hace una sola petición y trae talla y color, también de una muestra", async ({ page }) => {
  await open(page);
  await expect(row(page, "RC-50")).toBeVisible();
  await forgetRequests(page);
  await row(page, "RC-50").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Talla CH · Color AZUL MARINO · SKU-1");
  await expect(dialog).toContainText("Talla CH · Color ROJO · SKU-2");
  // El renglón de OP que no viene en el detalle conserva su aviso.
  await expect(dialog.getByText("No se pudo cargar la talla y el color de este renglón")).toHaveCount(1);
  expect(await requests(page)).toEqual(["detalle 50"]);
});

test("después de inspeccionar solo se pide el onboarding; el contador suma y lo demás queda viejo", async ({
  page,
}) => {
  await open(page);
  // Deja el historial en caché y vuelve.
  await tab(page, "Inspeccionadas").click();
  await expect(row(page, "RC-47")).toBeVisible();
  await tab(page, "Por inspeccionar").click();

  await inspect(page);
  await expect(row(page, "RC-50")).toHaveCount(0);
  await expect(tab(page, "Por inspeccionar")).toContainText("1");
  await expect(tab(page, "Inspeccionadas")).toContainText("3");
  expect(await requests(page)).toEqual(["alta", "onboarding"]);
  expect(await isInvalidated(page, ["receipt-detail", 50])).toBe(true);
  expect(await isInvalidated(page, ["quality-inspections", "filtros", {}])).toBe(true);

  // El historial se relee al abrirlo.
  await tab(page, "Inspeccionadas").click();
  await expect(row(page, "RC-50")).toBeVisible();
  await expect(tab(page, "Inspeccionadas")).toContainText("3");
});

test("si otra persona ya la inspeccionó, se releen la bandeja y el contador, y el historial queda viejo", async ({
  page,
}) => {
  await open(page);
  await tab(page, "Inspeccionadas").click();
  await expect(row(page, "RC-47")).toBeVisible();
  await tab(page, "Por inspeccionar").click();
  await page.evaluate(() => {
    const harness = window as unknown as HarnessWindow & { __inspection: (id: number, extra: object) => never };
    harness.__fail.alta = { estatus: "La recepción no está en espera de calidad." };
    harness.__pending = [51];
    harness.__done = [harness.__inspection(9, { recepcion_folio: "RC-50" }), ...harness.__done];
  });

  await inspect(page);
  await expect(row(page, "RC-50")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tab(page, "Inspeccionadas")).toContainText("3");
  expect(await requests(page)).toEqual(["alta", "onboarding", "resumen"]);
  expect(await isInvalidated(page, ["quality-inspections", "filtros", {}])).toBe(true);
});

test("si falla la recarga después de inspeccionar, se conservan los pendientes", async ({ page }) => {
  await open(page);
  await expect(row(page, "RC-51")).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as HarnessWindow).__fail.onboarding = { error: "Falló la recarga." };
  });
  await inspect(page);
  await expect.poll(() => requests(page)).toEqual(["alta", "onboarding"]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row(page, "RC-51")).toBeVisible();
  await expect(page.getByText("Error al cargar las recepciones en espera de calidad")).toHaveCount(0);
  await expect(tab(page, "Por inspeccionar")).toContainText("2");
});

test("después de revertir se piden el onboarding y el historial abierto, con sus opciones y su contador", async ({ page }) => {
  await open(page, { search: "?tab=inspeccionadas" });
  await revert(page, "RC-47");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: "RC-47" })).toContainText("Anulada");
  expect(await requests(page)).toEqual(["filtros {}", LISTA, "onboarding", "resumen", "revertir"]);

  await button(page, "Filtrar por resultado").click();
  await expect(page.getByRole("menuitemradio", { name: "Anulada" })).toBeVisible();
});

test("revertir con el contador aún cargando no lo deja en «…»", async ({ page }) => {
  await open(page, { search: "?tab=inspeccionadas", hold: { resumen: true } });
  await expect(row(page, "RC-47")).toBeVisible();
  await expect(tab(page, "Inspeccionadas")).toContainText("…");
  await hold(page, "resumen", false);
  await revert(page, "RC-47");
  await expect(tab(page, "Inspeccionadas")).toContainText("2");
  // La respuesta de la petición cancelada ya no cuenta.
  await release(page, "resumen", resumen(99));
  await expect(tab(page, "Inspeccionadas")).toContainText("2");
});

test("después de revertir, el contador coincide con la tabla aunque otra persona haya inspeccionado", async ({
  page,
}) => {
  await open(page, { search: "?tab=inspeccionadas" });
  await expect(row(page, "RC-47")).toBeVisible();
  await expect(tab(page, "Inspeccionadas")).toContainText("2");
  await page.evaluate(() => {
    const harness = window as unknown as HarnessWindow & { __inspection: (id: number, extra: object) => never };
    harness.__done = [...harness.__done, harness.__inspection(9, { recepcion_folio: "RC-49" })];
  });
  await revert(page, "RC-47");
  await expect(page.getByText("Mostrando 1-3 de 3")).toBeVisible();
  await expect(tab(page, "Inspeccionadas")).toContainText("3");
});

test.describe("el contador después de inspeccionar, con un resumen/ en curso", () => {
  test("una respuesta anterior al alta no pisa la suma", async ({ page }) => {
    await open(page);
    await expect(tab(page, "Inspeccionadas")).toContainText("2");
    await hold(page, "resumen", true);
    await page.getByRole("button", { name: /actualizar/i }).first().click();
    await inspect(page);
    await expect(tab(page, "Inspeccionadas")).toContainText("3");
    await release(page, "resumen", resumen(2));
    await page.waitForTimeout(100);
    await expect(tab(page, "Inspeccionadas")).toContainText("3");
    expect(await requests(page)).toEqual(["alta", "onboarding"]);
  });

  test("si llegó durante el alta y ya la incluye, no se suma otra vez", async ({ page }) => {
    await open(page);
    await expect(tab(page, "Inspeccionadas")).toContainText("2");
    await hold(page, "resumen", true);
    await hold(page, "alta", true);
    await page.getByRole("button", { name: /actualizar/i }).first().click();
    await inspect(page);
    await expect.poll(() => requests(page)).toEqual(["alta"]);
    await release(page, "resumen", resumen(3));
    // El diálogo abierto deja las pestañas con `aria-hidden`.
    await expect(page.getByRole("tab", { name: "Inspeccionadas", includeHidden: true })).toContainText("3");
    await hold(page, "resumen", false);
    await page.evaluate(() => {
      const harness = window as unknown as HarnessWindow & { __inspection: (id: number) => never };
      harness.__done = [harness.__inspection(9), ...harness.__done];
      harness.__pending = [51];
    });
    await release(page, "alta", { calidad_inspeccion: { id: 9, recepcion_folio: "RC-50" } });
    await expect(row(page, "RC-50")).toHaveCount(0);
    await expect.poll(() => requests(page)).toEqual(["alta", "onboarding", "resumen"]);
    await expect(tab(page, "Inspeccionadas")).toContainText("3");
  });

  test("si aún no cargaba, se cancela y se vuelve a pedir", async ({ page }) => {
    await open(page, { hold: { resumen: true } });
    await expect(row(page, "RC-50")).toBeVisible();
    await hold(page, "resumen", false);
    await inspect(page);
    await expect(tab(page, "Inspeccionadas")).toContainText("3");
    await release(page, "resumen", resumen(2));
    await page.waitForTimeout(100);
    await expect(tab(page, "Inspeccionadas")).toContainText("3");
    expect(await requests(page)).toEqual(["alta", "onboarding", "resumen"]);
  });
});

for (const [name, search] of [
  ["la fila sigue en la página", "?tab=inspeccionadas"],
  ["la fila sale del filtro", "?tab=inspeccionadas&estado=aprobada"],
] as const) {
  test(`si el backend rechaza la reversa, «Revertir calidad» se quita: ${name}`, async ({ page }) => {
    await open(page, { search });
    await row(page, "RC-47").click();
    await expect(button(page, "Revertir calidad")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Otra persona la revirtió.
    await page.evaluate(() => {
      const harness = window as unknown as HarnessWindow;
      harness.__fail.revertir = { estado: "La inspección ya está anulada." };
      harness.__done = [{ ...harness.__done[0], estado: "anulada", recepcion_estatus: 4 }, harness.__done[1]];
    });
    await revert(page, "RC-47");
    // El detalle sigue abierto con su copia, ya sin la acción.
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toContainText("Inspección de RC-47");
    await expect(button(page, "Revertir calidad")).toHaveCount(0);
  });
}

test("«Reintentar» recupera la lista, las opciones y el contador", async ({ page }) => {
  await open(page, { search: "?tab=inspeccionadas", down: true });
  const retry = button(page, "Reintentar");
  await expect(retry).toBeVisible();
  await expect(tab(page, "Por inspeccionar")).toContainText("—");
  await expect(tab(page, "Inspeccionadas")).toContainText("—");
  // Las opciones agotan su reintento automático después que la lista.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as HarnessWindow).__client.getQueryState(["quality-inspections", "filtros", {}])?.status,
      ),
    )
    .toBe("error");

  await page.evaluate(() => {
    (window as unknown as HarnessWindow).__down = false;
  });
  await forgetRequests(page);
  await retry.click();
  await expect(row(page, "RC-47")).toBeVisible();
  await expect(tab(page, "Inspeccionadas")).toContainText("2");
  expect(await requests(page)).toEqual(["filtros {}", LISTA, "resumen"]);
});

test("solo con R-WMS-RECEPCIONES, los pedidos no son enlaces, tampoco en el menú «+N»", async ({ page }) => {
  const user = { id: "2", role: "user", permissions: ["R-WMS-RECEPCIONES"] };
  await open(page, { search: "?tab=inspeccionadas", user });
  await expect(page.getByText("P-90").first()).toBeVisible();
  await expect(page.getByRole("link")).toHaveCount(0);
  const url = page.url();
  await button(page, "Ver los 2 pedidos").first().focus();
  await page.keyboard.press("Enter");
  const [first, second] = ["P-90", "P-91"].map((name) => page.getByRole("menuitem", { name }));

  // Las flechas recorren los pedidos, marcados como no disponibles.
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("ArrowDown");
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute("aria-disabled", "true");

  // Elegir uno, con el teclado o el ratón, no hace nada: el menú sigue abierto.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(second).toBeFocused();
  await first.click({ force: true });
  await expect(first).toBeVisible();
  expect(page.url()).toBe(url);
  await expect(page.getByRole("link")).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(second).toHaveCount(0);
});

test("con acceso a pedidos, el folio y los del menú «+N» enlazan con su origen", async ({ page }) => {
  const user = { id: "2", role: "user", permissions: ["R-WMS-RECEPCIONES", "R-WMS-PEDIDOS"] };
  await open(page, { search: "?tab=inspeccionadas", user });
  const href = (id: number) => `/orders/${id}?from=quality&lista=tab%3Dinspeccionadas`;
  await expect(page.getByRole("link", { name: "P-90" }).first()).toHaveAttribute("href", href(90));
  await button(page, "Ver los 2 pedidos").first().click();
  await expect(page.getByRole("menuitem", { name: "P-91" })).toHaveAttribute("href", href(91));

  // Sin nada que conservar, el enlace es el de siempre.
  await page.goto(`${ORIGIN}/wms/quality-inspections`);
  await expect(page.getByRole("link", { name: "P-90" }).first()).toHaveAttribute("href", "/orders/90?from=quality");
});

test("los enlaces al pedido llevan la vista validada, y «Volver a Calidad» regresa a ella", async ({ page }) => {
  const view = "tab=inspeccionadas&estado=aprobada&search=RC&ordering=-estado&page_size=50";
  await open(page, { search: `?${view}&inspector=x&redirect=//evil.test` });
  const link = page.getByRole("link", { name: "P-90" }).first();
  await expect(link).toBeVisible();
  const backOf = async (href: string | null) => {
    const query = Object.fromEntries(new URL(href!, ORIGIN).searchParams);
    return resolveBack(query.from, query, () => true);
  };
  const back = await backOf(await link.getAttribute("href"));
  expect(back.label).toBe("Volver a Calidad");
  const target = new URL(back.href, ORIGIN);
  expect(target.pathname).toBe("/wms/quality-inspections");
  expect(Object.fromEntries(target.searchParams)).toEqual(Object.fromEntries(new URLSearchParams(view)));

  await button(page, "Ver los 2 pedidos").first().click();
  expect(await backOf(await page.getByRole("menuitem", { name: "P-91" }).getAttribute("href"))).toEqual(back);

  // El enlace de regreso abre la misma vista, con la misma consulta.
  await page.goto(`${ORIGIN}${back.href}`);
  await expect(row(page, "RC-47")).toBeVisible();
  expect(await requests(page)).toContain(
    'lista {"estado":"aprobada","search":"RC","ordering":"-estado,-id","limit":50,"offset":0}',
  );
});

test.describe("«Auditoría externa» (EC-1122)", () => {
  const alta = (page: Page) =>
    page.evaluate(() => (window as unknown as { __altaPayload: unknown }).__altaPayload);
  const lineValues = (page: Page) =>
    page.getByRole("dialog").locator("li").evaluateAll((items) =>
      items.map((item) =>
        [...item.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")].map((el) => [
          el.name.replace(/^lineas\[\d+\]\./, ""),
          el.value,
          el.disabled,
        ]),
      ),
    );

  test("marcar llena y bloquea los renglones; desmarcar devuelve lo capturado tal cual", async ({ page }) => {
    await open(page);
    await row(page, "RC-50").click();
    const dialog = page.getByRole("dialog");
    // Renglón 1: 2 aprobadas + 1 rechazada con motivo; renglón 2 rechazado; renglón 3 sin tocar.
    await dialog.locator('input[name="lineas[0].cantidad_aprobada"]').fill("2");
    await dialog.locator('input[name="lineas[0].motivo_rechazo"]').fill("ROTO");
    await button(page, "Rechazar todo SKU-2").click();
    await dialog.locator('input[name="lineas[1].motivo_rechazo"]').fill("MANCHA");
    const before = await lineValues(page);
    expect(before[0]).toEqual([
      ["cantidad_aprobada", "2", false], ["cantidad_rechazada", "1", false], ["resultado", "liberado", false],
      ["motivo_rechazo", "ROTO", false],
    ]);

    await dialog.locator('label[for="auditoria_externa"]').click();
    await expect(dialog.locator("#auditoria_externa")).toBeChecked();
    const locked = await lineValues(page);
    for (const fields of locked) {
      expect(fields).toEqual([
        ["cantidad_aprobada", "3", true], ["cantidad_rechazada", "0", true], ["resultado", "liberado", true],
      ]);
    }
    await expect(button(page, "Aprobar todo (liberado)")).toBeDisabled();
    await expect(button(page, "Rechazar todo SKU-2")).toBeDisabled();
    await expect(button(page, "Aprobar todo SKU-2")).toBeDisabled();

    await dialog.locator('label[for="auditoria_externa"]').click();
    await expect(dialog.locator("#auditoria_externa")).not.toBeChecked();
    expect(await lineValues(page)).toEqual(before);
    // El renglón que nadie tocó sigue sin errores a la vista.
    await expect(dialog.locator("li").nth(2).getByRole("alert")).toHaveCount(0);
  });

  test("con la casilla se manda auditoria_externa y detalle liberado; sin ella, sin la llave", async ({ page }) => {
    await open(page);
    await row(page, "RC-50").click();
    await page.getByRole("dialog").locator('label[for="auditoria_externa"]').click();
    await page.getByLabel("Inspector").selectOption("5");
    await button(page, "Registrar").last().click();
    await expect.poll(() => alta(page)).toEqual({
      recepcion: 50,
      inspector: 5,
      auditoria_externa: true,
      detalle: [1, 2, 3].map((id) => ({
        recepcion_detalle: id, cantidad_aprobada: "3.00", cantidad_rechazada: "0.00", resultado: "liberado",
        motivo_rechazo: null,
      })),
    });

    await row(page, "RC-51").click();
    await button(page, "Aprobar todo (liberado)").click();
    await page.getByLabel("Inspector").selectOption("5");
    await button(page, "Registrar").last().click();
    await expect.poll(() => alta(page)).toMatchObject({ recepcion: 51 });
    expect(Object.keys((await alta(page)) as object)).toEqual(["recepcion", "inspector", "detalle"]);
  });

  test("el 400 de auditoría se ve bajo su renglón", async ({ page }) => {
    const message =
      "Con auditoría externa se acepta toda la mercancía: el renglón 2 debe ir liberado y sin cantidad rechazada. Quita la casilla para rechazar.";
    await open(page);
    await page.evaluate((detalle) => {
      (window as unknown as HarnessWindow).__fail.alta = { detalle };
    }, message);
    await row(page, "RC-50").click();
    await page.getByRole("dialog").locator('label[for="auditoria_externa"]').click();
    await page.getByLabel("Inspector").selectOption("5");
    await button(page, "Registrar").last().click();
    await expect(page.getByRole("dialog").locator("li").nth(1).getByRole("alert")).toHaveText(message);
  });

  test("historial: badge junto al resultado y Sí/No en el detalle", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const harness = window as unknown as HarnessWindow & { __inspection: (id: number, extra: object) => never };
      harness.__done = [
        harness.__inspection(7, { auditoria_externa: true }),
        // Sin el campo (backend anterior a nucleo-erp#1908): «No», como en la exportación.
        harness.__inspection(8, {}),
      ];
    });
    await tab(page, "Inspeccionadas").click();
    await expect(row(page, "RC-48")).toBeVisible();
    const badge = page.getByText("Auditoría externa", { exact: true });
    await expect(badge).toHaveCount(1);
    await expect(page.getByRole("row").filter({ has: badge })).toContainText("RC-47");

    await row(page, "RC-47").click();
    await expect(page.getByRole("dialog").getByText("Auditoría externa", { exact: true }).locator("..")).toContainText("Sí");
    await page.keyboard.press("Escape");
    await row(page, "RC-48").click();
    await expect(page.getByRole("dialog").getByText("Auditoría externa", { exact: true }).locator("..")).toContainText("No");
  });
});

test.describe("envío pendiente de la inspección (Idempotency-Key)", () => {
  const altas = (page: Page) =>
    page.evaluate(() => (window as unknown as { __altas?: { key: string; body: string }[] }).__altas ?? []);

  test("sin respuesta: aviso en el diálogo, sigue al cerrar y abrir otra, y «Reintentar envío» reusa la clave", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as unknown as { __lose: Record<string, number> }).__lose = { alta: 1 };
    });
    await row(page, "RC-50").click();
    await button(page, "Aprobar todo (liberado)").click();
    await page.getByLabel("Inspector").selectOption("5");
    await button(page, "Registrar").last().click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Reintentar envío")).toBeVisible();
    await expect(button(page, "Registrar inspección")).toBeDisabled();
    await expect(button(page, "Registrar inspección")).toHaveAttribute("aria-describedby", "quality-pending-create-note");

    // Cerrar y abrir OTRA recepción: sigue bloqueado y dice cuál está pendiente.
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await row(page, "RC-51").click();
    await expect(page.getByRole("dialog")).toContainText("Envío pendiente: recepción RC-50");

    // Desde el diálogo de OTRA recepción el reintento no lo cierra.
    await page.getByRole("dialog").getByRole("button", { name: "Reintentar envío" }).click();
    await expect(page.getByText("Reintentar envío")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toBeVisible();
    const [first, retry] = await altas(page);
    expect(retry).toEqual(first);
    expect(first.key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test("cada envío nuevo lleva una clave nueva; un 400 suelta la clave", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      (window as unknown as HarnessWindow).__fail.alta = { detalle: "El renglón 1 inspecciona más de lo recibido." };
    });
    await row(page, "RC-50").click();
    await button(page, "Aprobar todo (liberado)").click();
    await page.getByLabel("Inspector").selectOption("5");
    await button(page, "Registrar").last().click();
    await expect(page.getByRole("dialog").locator("li").first().getByRole("alert")).toContainText("inspecciona más");
    await expect(page.getByRole("dialog").getByText("Reintentar envío")).toHaveCount(0);

    await page.evaluate(() => {
      delete (window as unknown as HarnessWindow).__fail.alta;
    });
    await button(page, "Registrar").last().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const [first, second] = await altas(page);
    expect(second.key).not.toBe(first.key);
    expect(second.body).toBe(first.body);
  });
});

test.describe("envío pendiente: aviso, reintento y rechazos", () => {
  const altas = (page: Page) =>
    page.evaluate(() => (window as unknown as { __altas?: { key: string; body: string }[] }).__altas ?? []);
  /** Abre `folio`, aprueba todo, elige inspector y registra con la respuesta perdida. */
  const submitLost = async (page: Page, folio = "RC-50") => {
    await page.evaluate(() => {
      (window as unknown as { __lose: Record<string, number> }).__lose = { alta: 1 };
    });
    await row(page, folio).click();
    await button(page, "Aprobar todo (liberado)").click();
    await page.getByLabel("Inspector").selectOption("5");
    await button(page, "Registrar").last().click();
    await expect(page.getByRole("dialog").getByText("Reintentar envío")).toBeVisible();
  };
  const failNextAlta = (page: Page, data: unknown) =>
    page.evaluate((body) => {
      (window as unknown as HarnessWindow).__fail.alta = body;
    }, data);

  test("al cerrar el diálogo el aviso sigue sobre la tabla y su reintento no abre ni cierra nada", async ({ page }) => {
    await open(page);
    await submitLost(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const notice = page.locator("#quality-pending-create-list-note");
    await expect(notice).toContainText("Envío pendiente: recepción RC-50");

    await button(page, "Reintentar envío").click();
    await expect(page.getByText("Reintentar envío")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const [first, retry] = await altas(page);
    expect(retry).toEqual(first);
  });

  test("reintentar desde el diálogo de OTRA recepción lo deja abierto, con su captura y desbloqueado", async ({ page }) => {
    await open(page);
    await submitLost(page, "RC-50");
    await page.keyboard.press("Escape");
    await row(page, "RC-51").click();
    const dialog = page.getByRole("dialog");
    await button(page, "Aprobar todo (liberado)").click();
    await page.getByLabel("Inspector").selectOption("5");
    await expect(dialog).toContainText("Envío pendiente: recepción RC-50");
    await expect(button(page, "Registrar inspección")).toBeDisabled();

    await dialog.getByRole("button", { name: "Reintentar envío" }).click();
    await expect(page.getByText("Reintentar envío")).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('input[name="lineas[0].cantidad_aprobada"]')).toHaveValue("3");
    await expect(dialog.getByLabel("Inspector")).toHaveValue("5");
    await expect(button(page, "Registrar inspección")).toBeEnabled();
  });

  test("una respuesta perdida recarga la bandeja una sola vez", async ({ page }) => {
    await open(page);
    await expect(row(page, "RC-50")).toBeVisible();
    await page.evaluate(() => {
      (window as unknown as { __lose: Record<string, number> }).__lose = { alta: 1 };
    });
    await row(page, "RC-50").click();
    await button(page, "Aprobar todo (liberado)").click();
    await page.getByLabel("Inspector").selectOption("5");
    await forgetRequests(page);
    await button(page, "Registrar").last().click();
    await expect(page.getByRole("dialog").getByText("Reintentar envío")).toBeVisible();
    // Una vez cada una: la bandeja y el contador de «Inspeccionadas» (montado en su pestaña).
    await expect.poll(() => requests(page)).toEqual(["onboarding", "resumen"]);
    await page.waitForTimeout(300);
    expect(await requests(page)).toEqual(["onboarding", "resumen"]);
  });

  test("un 400 al reintentar con el formulario de esa recepción se pinta bajo su renglón", async ({ page }) => {
    await open(page);
    await submitLost(page);
    await failNextAlta(page, { detalle: "El renglón 2 inspecciona más de lo recibido." });
    await button(page, "Reintentar envío").first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("li").nth(1).getByRole("alert")).toHaveText("El renglón 2 inspecciona más de lo recibido.");
    await expect(page.getByText("Reintentar envío")).toHaveCount(0);
    await expect(button(page, "Registrar inspección")).toBeEnabled();
  });

  test("el 400 «no está en espera de calidad» al reintentar cierra el diálogo", async ({ page }) => {
    await open(page);
    await submitLost(page);
    await failNextAlta(page, { estatus: "La recepción no está en espera de calidad." });
    await button(page, "Reintentar envío").first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Reintentar envío")).toHaveCount(0);
  });

  test("un reenvío que responde la inspección ya anulada no dice que la recepción quedó cerrada", () => {
    const data = (estado: string) =>
      ({ calidad_inspeccion: { recepcion_folio: "RC-50", estado }, movimiento_id: 1, movimiento_inventario_id: 1 }) as unknown as CreateQualityInspectionResponse;
    expect(qualityPendingCreatedMessage(data("aprobada"))).toBe("Inspección registrada: RC-50 quedó cerrada");
    expect(qualityPendingCreatedMessage(data("anulada"))).toBe(
      "La inspección de RC-50 sí se registró, pero después se revirtió: la recepción volvió a En calidad.",
    );
  });
});
