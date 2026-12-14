import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1098: «Reintentar envío» de un alta de Compras con la respuesta perdida
 * recibe un `400` de validación. El backend no consumió la clave (la reserva se
 * revierte con el alta fallida, `finanzas/api/idempotencia.py`), así que el
 * envío pendiente se suelta: el bloqueo se libera, el siguiente envío lleva una
 * clave NUEVA con su cuerpo nuevo (como cobros y pagos: `usePendingCreate`
 * limpia tras un error definitivo) y nunca la vieja con otro cuerpo, que sería
 * un `idempotency_mismatch`.
 *
 * Monta los hooks REALES de cada documento; solo se sustituyen los servicios.
 */

const send = (name: string) => `exports.${name} = function (submission) { return window.__send(submission); };`;

const STUBS = {
  "next/navigation": `
    exports.usePathname = function () { return "/"; };
    exports.useSearchParams = function () { return new URLSearchParams(); };
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
  `,
  "@/src/features/purchase-orders/services/actions": `
    ${send("postPurchaseOrder")}
    exports.searchPurchaseOrderProducts = function () { return Promise.resolve({ productos: [], truncado: false }); };
    exports.searchPurchaseOrderVariants = function () { return Promise.resolve({ variantes: [], truncado: false }); };
  `,
  "@/src/features/purchase-needs/services/actions": `
    ${send("createOcFromNeeds")}
    exports.getNeedGroups = function () { return Promise.resolve([]); };
  `,
  "@/src/features/receipts/services/actions": send("createReceipt"),
  "@/src/features/supplier-invoices/services/actions": send("createSupplierInvoice"),
};

/**
 * Backend simulado: `window.__script` es la lista de respuestas, en orden:
 * `"lose"` (sin respuesta), `"ok"` o `{ status, data }` (un error con cuerpo).
 * `window.__sent` guarda cada envío (clave y cuerpo exactos).
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var hooks = {
    oc: window.__modules[4].usePurchaseOrderPendingCreate,
    necesidades: window.__modules[5].useOcFromNeedsPendingCreate,
    recepcion: window.__modules[6].useReceiptPendingCreate,
    factura: window.__modules[7].useSupplierInvoicePendingCreate,
  };
  var Step2 = window.__modules[8].PurchaseOrderOnboardingStep2;
  var useLines = window.__modules[9].usePurchaseOrderLines;
  var Toaster = window.__modules[10].Toaster;
  var distribute = window.__modules[4].distributePurchaseOrderCreateError;
  // Errores de axios de verdad: algunos parsers usan \`instanceof AxiosError\`.
  var AxiosError = window.__modules[11].AxiosError;
  var h = React.createElement;

  window.__sent = [];
  window.__script = [];
  window.__send = function (submission) {
    window.__sent.push({ key: submission.key, body: submission.body });
    var next = window.__script.shift() || "ok";
    if (next === "lose") return Promise.reject(new AxiosError("Network Error", "ERR_NETWORK"));
    if (next === "ok") {
      return Promise.resolve({ id: 7, folio: "F-7", estatus: "Borrador", oc: 1, orden_compra: { id: 7, folio: null, estatus: 1 } });
    }
    return Promise.reject(new AxiosError(String(next.status), "ERR_BAD_REQUEST", undefined, undefined, {
      status: next.status, statusText: "", headers: {}, config: { headers: {} }, data: next.data
    }));
  };

  var doc = new URLSearchParams(location.search).get("doc");
  var noop = function () {};

  // Los cuatro documentos: el envío pendiente queda en window.__pc.
  function Probe() {
    var pc = hooks[doc]({ onDone: noop, onOpen: noop, onCreated: noop });
    window.__pc = pc;
    return h("p", { "data-testid": "state" }, pc.isBlocked ? "bloqueado" : "libre");
  }

  // Paso 2 REAL del alta de OC, con el aviso como lo pinta el step manager.
  function OcStep2() {
    var pc = hooks.oc({ onDone: noop });
    window.__pc = pc;
    var lines = useLines();
    var state = React.useState([]);
    React.useEffect(function () {
      lines.toggle({ key: "p:11", producto: 11, productoVariante: null, sku: null, nombre: "TELA AZUL", atributos: null, descripcion: "TELA AZUL", precioInicial: "10" });
    }, []);
    return h("div", null,
      // Como \`PurchaseOrderOnboardingStepManager\`: el rechazo se reparte en el formulario.
      pc.isBlocked ? h("button", { type: "button", onClick: function () {
        void pc.retry({ onFailed: function (error, sent) { distribute(error, sent, { onLineErrors: state[1] }); } });
      } }, "Reintentar envío") : null,
      h(Step2, {
        step1Data: { orden_compra: { sucursal: 1, almacen: 2, proveedor: 8, moneda: 1, fecha_vencimiento: null, referencia: "", observaciones: "", tipo_compra: "MP", pedidos: [] } },
        onboardingData: undefined,
        lines: lines,
        pendingCreate: pc,
        onSuccess: noop,
        onHeaderFieldErrors: noop,
        lineErrors: state[0],
        onLineErrors: state[1],
        onBack: function () { window.__back = (window.__back || 0) + 1; },
      }));
  }

  var client = new Query.QueryClient({ defaultOptions: { queries: { retry: false } } });
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null, h(Query.QueryClientProvider, { client: client }, doc === "oc-step2" ? h(OcStep2) : h(Probe), h(Toaster))));
`;

interface HarnessWindow {
  __sent: { key: string; body: string }[];
  __send: (submission: { key: string; body: string }) => Promise<unknown>;
  __script: unknown[];
  __pc: {
    isBlocked: boolean;
    begin: (payload: unknown, meta: unknown) => { key: string; body: string } | null;
    markLost: () => void;
    retry: () => Promise<string>;
  };
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (page: Page, doc: string) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@radix-ui/themes",
      "@/src/features/purchase-orders/hooks/usePostPurchaseOrder",
      "@/src/features/purchase-needs/hooks/usePurchaseNeeds",
      "@/src/features/receipts/hooks/useCreateReceipt",
      "@/src/features/supplier-invoices/hooks/useCreateSupplierInvoice",
      "@/src/features/purchase-orders/components/PurchaseOrderOnboardingStep2",
      "@/src/features/purchase-orders/hooks/usePurchaseOrderLines",
      "react-hot-toast",
      "axios",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: "http://api.test/api/v1" },
      stubs: STUBS,
    },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${ORIGIN}/?doc=${doc}`);
  expect(errors).toEqual([]);
};

const sent = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__sent);

/** Un `400` de validación de cada documento, con su forma real. */
const VALIDATION_400 = {
  oc: { detalle: { "0": { cantidad: ["Asegúrese de que este valor es mayor o igual a 1."] } } },
  necesidades: { necesidades: "Solo se consolidan necesidades pendientes." },
  recepcion: { detalle: { "0": { cantidad_recibida: ["Excede la cantidad pendiente por recibir."] } } },
  factura: { factura_proveedor_detalles: { "0": { cantidad: ["Solo quedan 4 por facturar (recibido 10, ya facturado 6)."] } } },
} as const;

const MESSAGES: Record<keyof typeof VALIDATION_400, string> = {
  oc: "Asegúrese de que este valor es mayor o igual a 1.",
  necesidades: "Solo se consolidan necesidades pendientes.",
  recepcion: "Excede la cantidad pendiente por recibir.",
  factura: "Solo quedan 4 por facturar (recibido 10, ya facturado 6).",
};

for (const doc of Object.keys(VALIDATION_400) as (keyof typeof VALIDATION_400)[]) {
  test(`${doc}: un 400 al reintentar suelta el envío y el siguiente lleva clave nueva`, async ({ page }) => {
    await open(page, doc);
    const state = page.getByTestId("state");
    await expect(state).toHaveText("libre");

    // Primer envío: la respuesta se pierde.
    await page.evaluate((data) => {
      const w = window as unknown as HarnessWindow;
      w.__script = ["lose", { status: 400, data }];
      // `meta`: lo que cada módulo guarda para nombrar errores (la OC, sus renglones).
      const submission = w.__pc.begin({ intento: 1 }, [{ key: "p:11", label: "TELA AZUL" }]);
      void w.__send(submission!).catch(() => w.__pc.markLost());
    }, VALIDATION_400[doc]);
    await expect(state).toHaveText("bloqueado");
    // Con el envío pendiente no se captura otro.
    expect(await page.evaluate(() => (window as unknown as HarnessWindow).__pc.begin({ intento: 9 }, []))).toBeNull();

    // «Reintentar envío»: mismo cuerpo y misma clave; el backend responde 400.
    const outcome = await page.evaluate(() => (window as unknown as HarnessWindow).__pc.retry());
    expect(outcome).toBe("failed");
    await expect(state).toHaveText("libre");

    // El toast trae el texto del backend, tal cual.
    const message = MESSAGES[doc];
    await expect(page.getByText(message, { exact: false }).first()).toBeVisible();

    // Corregido, el siguiente envío lleva una clave NUEVA con su cuerpo nuevo.
    const next = await page.evaluate(() => (window as unknown as HarnessWindow).__pc.begin({ intento: 2 }, []));
    const [first, retry] = await sent(page);
    expect(retry).toEqual(first);
    expect(next).not.toBeNull();
    expect(next!.key).not.toBe(first.key);
    expect(next!.key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(JSON.parse(next!.body)).toEqual({ intento: 2 });
  });
}

test("OC: tras el 400 del reintento, «Volver» y «Crear Orden» se habilitan y el renglón muestra su error", async ({ page }) => {
  await open(page, "oc-step2");
  const crear = page.getByRole("button", { name: "Crear Orden" });
  const volver = page.getByRole("button", { name: "Volver" });
  await expect(crear).toBeEnabled();

  await page.evaluate((data) => {
    (window as unknown as HarnessWindow).__script = ["lose", { status: 400, data }, "ok"];
  }, VALIDATION_400.oc);
  await crear.click();
  await expect(page.getByRole("button", { name: "Reintentar envío" })).toBeVisible();
  await expect(crear).toBeDisabled();
  await expect(volver).toBeDisabled();

  await page.getByRole("button", { name: "Reintentar envío" }).click();
  await expect(page.getByRole("button", { name: "Reintentar envío" })).toHaveCount(0);
  await expect(crear).toBeEnabled();
  await expect(volver).toBeEnabled();
  await expect(page.getByText("Revisa estos productos:")).toBeVisible();
  await expect(page.getByText("Asegúrese de que este valor es mayor o igual a 1.").first()).toBeVisible();

  // Nuevo envío: clave nueva, mismo formulario.
  await crear.click();
  await expect.poll(async () => (await sent(page)).length).toBe(3);
  const [first, retry, again] = await sent(page);
  expect(retry).toEqual(first);
  expect(again.key).not.toBe(first.key);
  expect(JSON.parse(again.body)).toEqual(JSON.parse(first.body));
  expect(JSON.parse(again.body)).toMatchObject({ orden_compra: { proveedor: 8 }, detalle: [{ producto: 11 }] });
});
