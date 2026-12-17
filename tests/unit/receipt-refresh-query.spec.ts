import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-996: tras un 400 por renglón, Nueva Recepción rearma la orden elegida con
 * la consulta de la que salió su fila (`q` y `tipo_compra` guardados con la
 * selección), no con lo que el buscador tenga después. Monta el
 * `ReceiptStepManager` REAL; solo se sustituyen las dos acciones del servicio.
 */

const STUBS = {
  // ESM que el arnés no carga; aquí no se navega.
  "next/navigation": `
    exports.usePathname = function () { return "/"; };
    exports.useSearchParams = function () { return new URLSearchParams(); };
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
  `,
  // La oferta de encuadres RFID (EC-985) lee el permiso de la sesión: sin
  // sesión no se ofrece nada y este arnés no la necesita.
  "next-auth/react": `
    exports.useSession = function () { return { data: null, status: "unauthenticated" }; };
  `,
  "@/src/features/receipts/services/actions": `
    exports.getReceiptOnboargingData = function (params) { return window.__onboarding(params); };
    // EC-1098: el alta viaja como { key, body } (Idempotency-Key + cuerpo serializado).
    exports.createReceipt = function (submission) {
      window.__submissions.push({ key: submission.key, body: submission.body });
      return window.__create(JSON.parse(submission.body));
    };
  `,
};

/**
 * Backend simulado. `window.__orders` son las OC recibibles; `?q=` filtra por
 * folio. `window.__create` responde el 400 de `window.__createError` (por
 * omisión, uno por renglón).
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var Manager = window.__modules[4].ReceiptStepManager;
  var Toaster = window.__modules[5].Toaster;
  var useReceiptPendingCreate = window.__modules[6].useReceiptPendingCreate;
  var h = React.createElement;
  // La recepción pendiente vive en la vista (EC-1098); aquí, en un envoltorio.
  var Root = function () {
    var retryTargetRef = React.useRef(null);
    var pendingCreate = useReceiptPendingCreate({ retryTargetRef: retryTargetRef });
    return h(Manager, { pendingCreate: pendingCreate, retryTargetRef: retryTargetRef });
  };

  var oc = function (id, pendiente) {
    return {
      id: id, folio: "OC-1-" + id, tipo_compra: "MP", estatus: "ACEPTADA", proveedor_id: 1,
      proveedor_nombre: "ACME", sucursal_id: 1, almacen_id: 7, fecha_oc: "2026-11-30",
      detalle: [{
        id: 500 + id, producto_id: 1, producto_nombre: "Tela " + id, producto_codigo: "T" + id,
        producto_cod_proscai: null, producto_variante_id: null, producto_variante_sku: null,
        producto_variante_color: null, producto_variante_talla: null,
        cantidad_ordenada: "10", cantidad_recibida: String(10 - pendiente),
        cantidad_pendiente: String(pendiente), descripcion: ""
      }]
    };
  };
  window.__orders = [oc(115, 10), oc(9, 10)];
  window.__oc = oc;
  window.__requests = [];
  window.__submissions = [];
  window.__onboarding = function (params) {
    window.__requests.push(params);
    var orders = window.__orders.filter(function (o) {
      return (!params.q || o.folio.indexOf(params.q) >= 0) && (!params.tipoCompra || o.tipo_compra === params.tipoCompra);
    });
    return Promise.resolve({
      user: { id: 1, email: "x" }, empresa_id: 1,
      catalogos: {
        almacenes: [{ id_almacen: 7, codigo: "TEL", nombre: "TELAS", sucursal_id: 1, requiere_ubicacion: false,
          tipo_almacen: "MP", es_producto_terminado: false }],
        ubicaciones: [],
        series_recepcion: [{ id_serie_folio: 1, tipo_documento: "RECEPCION", serie: "RT", sucursal_id: 1 }]
      },
      busqueda: {
        ordenes_compra: JSON.parse(JSON.stringify(orders)), ordenes_produccion: [], salidas_maquila: []
      }
    });
  };
  window.__createError = { detalle: { "0": { cantidad_recibida: ["Excede la cantidad pendiente por recibir."] } } };
  window.__create = function () {
    var error = new Error("400");
    error.isAxiosError = true;
    error.response = { status: 400, data: window.__createError };
    return Promise.reject(error);
  };
  var client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null, h(Query.QueryClientProvider, { client: client }, h(Root), h(Toaster))));
`;

interface HarnessWindow {
  __submissions: { key: string; body: string }[];
  __create: (payload: unknown) => Promise<unknown>;
  __requests: { q: string; tipoCompra: string | null }[];
  __orders: unknown[];
  __oc: (id: number, pendiente: number) => unknown;
  __createError: unknown;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (page: Page) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@radix-ui/themes",
      "@/src/features/receipts/components/ReceiptStepManager",
      "react-hot-toast",
      "@/src/features/receipts/hooks/useCreateReceipt",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(ORIGIN);
  expect(errors).toEqual([]);
};

const requests = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__requests.map((r) => `${r.q}|${r.tipoCompra ?? ""}`));

/**
 * Busca "OC-1", elige OC-1-115, sigue tecleando hasta "OC-1-9" (que ya no la
 * trae), avanza y registra: el backend responde el 400 por renglón.
 */
const submitFromStaleSearch = async (
  page: Page,
  { tipo, after, createError }: { tipo?: string; after: [number, number][]; createError?: unknown },
) => {
  await open(page);
  if (createError) {
    await page.evaluate((data) => {
      (window as unknown as HarnessWindow).__createError = data;
    }, createError);
  }
  if (tipo) await page.getByRole("button", { name: tipo, exact: true }).click();
  const search = page.getByPlaceholder("Buscar por folio, referencia o proveedor...");
  await search.fill("OC-1");
  await expect.poll(() => requests(page)).toContain(`OC-1|${tipo ? "MP" : ""}`);
  await page.getByText("OC-1-115", { exact: true }).click();
  await search.fill("OC-1-9");
  await expect.poll(() => requests(page)).toContain(`OC-1-9|${tipo ? "MP" : ""}`);
  await page.getByRole("button", { name: /Siguiente: Registrar Recepción/ }).click();
  // Sin serie propuesta (EC-1124): se elige RT.
  await page.getByRole("button", { name: "RT", exact: true }).click();
  await page.getByRole("button", { name: "Recibir todo" }).click();
  const before = (await requests(page)).length;
  // Lo que el backend responderá DESPUÉS del 400: `[id, pendiente]` por OC.
  await page.evaluate((orders) => {
    const w = window as unknown as HarnessWindow;
    w.__orders = orders.map(([id, pendiente]) => w.__oc(id, pendiente));
  }, after);
  await page.getByRole("button", { name: "Registrar Recepción" }).click();
  return before;
};

for (const tipo of [undefined, "Materia prima"]) {
  const suffix = tipo ? "MP" : "";
  test.describe(`refresco tras un 400 por renglón${tipo ? " con tipo de compra" : ""}`, () => {
    test("relee la consulta de la fila elegida y sigue en el paso 2 con la orden rearmada", async ({ page }) => {
      // Después del 400, a OC-1-115 le quedan 6 piezas.
      const before = await submitFromStaleSearch(page, { tipo, after: [[115, 6], [9, 10]] });
      await expect.poll(async () => (await requests(page)).slice(before)).toContain(`OC-1|${suffix}`);
      expect((await requests(page)).slice(before)).not.toContain(`OC-1-9|${suffix}`);
      await expect(page.getByText(/Orden: OC-1-115/)).toBeVisible();
      await expect(page.getByText(/de 6 pzas pendientes/)).toBeVisible();
      await expect(page.getByText(/La orden ya no tiene piezas por recibir/)).toHaveCount(0);
    });

    test("si esa consulta ya no trae la orden, vuelve al paso 1 con el aviso", async ({ page }) => {
      // OC-1-115 ya se recibió completa en otra parte.
      const before = await submitFromStaleSearch(page, { tipo, after: [[9, 10]] });
      await expect.poll(async () => (await requests(page)).slice(before)).toContain(`OC-1|${suffix}`);
      await expect(page.getByText(/La orden ya no tiene piezas por recibir/)).toBeVisible();
      await expect(page.getByPlaceholder("Buscar por folio, referencia o proveedor...")).toBeVisible();
      await expect(page.getByText(/Orden: OC-1-115/)).toHaveCount(0);
    });
  });
}

test.describe("origen rechazado por llave (EC-1032)", () => {
  test("400 en estatus: vuelve al paso 1, relee el onboarding y muestra el mensaje", async ({ page }) => {
    const message = "La orden de compra no está disponible para recepción.";
    const before = await submitFromStaleSearch(page, { after: [[9, 10]], createError: { estatus: [message] } });
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByPlaceholder("Buscar por folio, referencia o proveedor...")).toBeVisible();
    await expect(page.getByText(/Orden: OC-1-115/)).toHaveCount(0);
    // El paso 1 conserva la búsqueda "OC-1-9", ya en caché (15 min): solo se
    // relee porque el rechazo invalidó el onboarding.
    await expect.poll(async () => (await requests(page)).slice(before)).toContain("OC-1-9|");
  });

  test("400 suelto en detalle: se queda en el paso 2 sin releer el onboarding", async ({ page }) => {
    const message = "La recepción debe tener al menos un renglón con cantidad recibida.";
    const before = await submitFromStaleSearch(page, { after: [[9, 10]], createError: { detalle: [message] } });
    await expect(page.getByText(message)).toBeVisible();
    // La mutación ya terminó (el botón deja de decir "Registrando..."); un
    // refresco que llegara tarde se vería en esta ventana.
    await expect(page.getByRole("button", { name: "Registrar Recepción" })).toBeEnabled();
    for (let i = 0; i < 10; i++) {
      expect((await requests(page)).slice(before)).toEqual([]);
      await expect(page.getByText(/Orden: OC-1-115/)).toBeVisible();
      await page.waitForTimeout(100);
    }
  });
});

test("OC sin proveedor: «Sin proveedor» en el paso 1 y el subtítulo sin guion (nucleo-erp#1643)", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const w = window as unknown as HarnessWindow;
    const order = w.__oc(115, 10) as Record<string, unknown>;
    w.__orders = [{ ...order, proveedor_id: null, proveedor_nombre: null }];
  });
  await page.getByPlaceholder("Buscar por folio, referencia o proveedor...").fill("OC-1-115");
  await expect(page.getByText("Sin proveedor", { exact: true })).toBeVisible();
  await page.getByText("OC-1-115", { exact: true }).click();
  await page.getByRole("button", { name: /Siguiente: Registrar Recepción/ }).click();
  await expect(page.getByText("Orden: OC-1-115", { exact: true })).toBeVisible();
  await expect(page.getByText(/null/)).toHaveCount(0);
});

test("respuesta perdida y 400 al reintentar: se suelta el aviso, el renglón muestra el error y el siguiente envío lleva clave nueva (EC-1098)", async ({ page }) => {
  await open(page);
  const message = "Excede la cantidad pendiente por recibir.";
  // Primer alta: sin respuesta. Reenvío: 400 por renglón. Después: 200.
  await page.evaluate((text) => {
    const w = window as unknown as HarnessWindow;
    const script: unknown[] = ["lose", { detalle: { "0": { cantidad_recibida: [text] } } }, "ok"];
    w.__create = () => {
      const next = script.shift();
      if (next === "ok") return Promise.resolve({ recepcion: { id: 500, folio: "RC-500" }, detalle: [] });
      const error = new Error("x") as Error & { isAxiosError: boolean; response?: unknown };
      error.isAxiosError = true;
      if (next !== "lose") error.response = { status: 400, data: next };
      return Promise.reject(error);
    };
  }, message);
  await page.getByPlaceholder("Buscar por folio, referencia o proveedor...").fill("OC-1-115");
  await page.getByText("OC-1-115", { exact: true }).click();
  await page.getByRole("button", { name: /Siguiente: Registrar Recepción/ }).click();
  // Sin serie propuesta (EC-1124): se elige RT.
  await page.getByRole("button", { name: "RT", exact: true }).click();
  await page.getByRole("button", { name: "Recibir todo" }).click();
  const registrar = page.getByRole("button", { name: "Registrar Recepción" });
  await registrar.click();

  const retry = page.getByRole("button", { name: "Reintentar envío" });
  await expect(retry).toBeVisible();
  await expect(registrar).toBeDisabled();
  // Solo lectura mientras el envío está pendiente: el reenvío manda lo ENVIADO.
  await expect(page.getByRole("button", { name: "Recibir todo" })).toBeDisabled();

  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(registrar).toBeEnabled();
  await expect(page.getByRole("button", { name: "Recibir todo" })).toBeEnabled();
  // El renglón lo pinta el formulario, como en el alta normal.
  await expect(page.locator("[data-line-error]").getByText(message)).toBeVisible();

  await registrar.click();
  await expect.poll(() => page.evaluate(() => (window as unknown as HarnessWindow).__submissions.length)).toBe(3);
  const [first, again, next] = await page.evaluate(() => (window as unknown as HarnessWindow).__submissions);
  expect(again).toEqual(first);
  expect(next.key).not.toBe(first.key);
  // El cuerpo nuevo sale del formulario: misma orden, pero otra
  // `fecha_recepcion` (la hora del envío). Con la clave vieja el backend
  // respondería `idempotency_mismatch`; por eso cada envío nuevo lleva otra.
  expect(JSON.parse(next.body).recepcion.orden_compra).toBe(JSON.parse(first.body).recepcion.orden_compra);
  expect(next.body).not.toBe(first.body);
});

test("400 al reintentar con OTRA orden en el formulario: solo el toast, la selección actual intacta (EC-1098)", async ({ page }) => {
  await open(page);
  const message = "La orden de compra no está disponible para recepción.";
  await page.evaluate((text) => {
    const w = window as unknown as HarnessWindow;
    const script: unknown[] = ["lose", { estatus: [text] }];
    w.__create = () => {
      const next = script.shift();
      const error = new Error("x") as Error & { isAxiosError: boolean; response?: unknown };
      error.isAxiosError = true;
      if (next !== "lose") error.response = { status: 400, data: next };
      return Promise.reject(error);
    };
  }, message);
  const search = page.getByPlaceholder("Buscar por folio, referencia o proveedor...");
  await search.fill("OC-1-115");
  await page.getByText("OC-1-115", { exact: true }).click();
  await page.getByRole("button", { name: /Siguiente: Registrar Recepción/ }).click();
  // Sin serie propuesta (EC-1124): se elige RT.
  await page.getByRole("button", { name: "RT", exact: true }).click();
  await page.getByRole("button", { name: "Recibir todo" }).click();
  await page.getByRole("button", { name: "Registrar Recepción" }).click();
  await expect(page.getByRole("button", { name: "Reintentar envío" })).toBeVisible();

  // Otra orden en el formulario (el aviso sigue arriba).
  await page.getByRole("button", { name: /Regresar a:/ }).click();
  await search.fill("OC-1-9");
  await page.getByText("OC-1-9", { exact: true }).click();
  await page.getByRole("button", { name: /Siguiente: Registrar Recepción/ }).click();
  await expect(page.getByText(/Orden: OC-1-9/)).toBeVisible();

  await page.getByRole("button", { name: "Reintentar envío" }).click();
  await expect(page.getByRole("button", { name: "Reintentar envío" })).toHaveCount(0);
  // El rechazo es de OC-1-115: se avisa, pero el formulario de OC-1-9 no se toca.
  await expect(page.getByText(message)).toBeVisible();
  await expect(page.getByText(/Orden: OC-1-9/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Registrar Recepción" })).toBeVisible();
});
