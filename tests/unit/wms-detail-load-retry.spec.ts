import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1101: los diálogos de detalle de WMS cuando falla su carga, con el patrón
 * del encuadre RFID (EC-1099). Monta los diálogos REALES en Chromium, con su
 * cliente HTTP y TanStack Query; solo se simula la red (como
 * `rfid-reconciliation-detail-retry.spec.ts`). "Reintentar" sale solo en lo
 * reintentable (red, timeout, 5xx, 408, 429) y relee el detalle; ningún otro
 * 4xx se pide dos veces y su mensaje es el del backend.
 *
 * El traspaso cubre la matriz completa (y el respaldo de su 403); el surtido
 * (cuerpo en un ternario), la recepción (hook compartido con Calidad y la
 * recepción de OC) y el pedido desde picking (`usePedidoDetail`, con el `retry`
 * opcional) prueban que el cableado es el mismo en las otras formas.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;

const noComponent = (name: string) => `exports.${name} = function () { return null; };`;
const textComponent = (name: string, text: string) =>
  `exports.${name} = function () { return require("react").createElement("p", null, ${JSON.stringify(text)}); };`;

interface FakeResponse {
  status: number;
  body: unknown;
}

interface DialogCase {
  entry: string;
  /** Expresión JS que crea el diálogo, con `h` y `Dialog` a mano. */
  render: string;
  detailPath: string;
  success: unknown;
  stubs: Record<string, string>;
}

const COMMON_STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "next/navigation": `exports.useRouter = function () { return { push: function () {} }; };`,
  // Solo su botón ("Revertir", "Cancelar"): basta para ver si la acción sigue en pantalla.
  "@/src/features/wms-cancellations/components/WmsCancelHeaderActions": `exports.WmsCancelHeaderActions = function (props) {
    return require("react").createElement("button", { type: "button" }, props.buttonLabel);
  };`,
};

const TRANSFER: DialogCase = {
  entry: "@/src/features/stock-transfers/components/StockTransferDetailDialog",
  render: `h(Dialog.StockTransferDetailDialog, { transferId: 154, open: true, onOpenChange: function () {} })`,
  detailPath: "/wms/transferencias/154/",
  success: {
    id: 154, folio: "TR-00032", status: "COMPLETADA", observaciones: null,
    fecha_creacion: "2026-11-03T14:58:01-06:00", almacen_origen: 1, almacen_origen_nombre: "PRODUCTO TERMINADO",
    almacen_destino: 28, almacen_destino_nombre: "APARTADOS", usuario: 1, usuario_nombre: "Usuario",
    transferencia_detalle: [],
  },
  stubs: {
    "@/src/features/stock-transfers/components/StockTransferPdfButton": noComponent("StockTransferPdfButton"),
  },
};

const PICKING: DialogCase = {
  entry: "@/src/features/picking/components/PickingDetailByIdDialog",
  render: `h(Dialog.PickingDetailByIdDialog, { orderId: 38, open: true, onOpenChange: function () {} })`,
  detailPath: "/wms/pickings/38/",
  success: { id: 38, folio: "PICK-000038", estado: "Pendiente", fecha_limite: null },
  stubs: {
    "@/src/features/picking/components/PickingDetailDialog": textComponent("PickingDetailContent", "Contenido del surtido"),
    "@/src/features/picking/components/PickingPdfButton": noComponent("PickingPdfButton"),
  },
};

const PEDIDO: DialogCase = {
  entry: "@/src/features/picking/components/PickingOrderDetailDialog",
  render: `h(Dialog.PickingOrderDetailDialog, {
    order: { id: 77, folio: "P-00077", cliente_nombre: "ACME" }, open: true, onOpenChange: function () {},
  })`,
  detailPath: "/ventas/pedidos/77/",
  success: {
    id: 77, folio: "P-00077", cliente_nombre: "ACME", destinatario: "Destinatario de prueba", ciudad_envio: null,
    forma_pago: null, metodo_pago: null, uso_cfdi: null, observaciones: null, detalles: [],
  },
  stubs: {
    "@/src/features/orders/components/OrderCurrencyContext": `
      exports.OrderCurrencyProvider = function (props) { return props.children; };
      exports.useOrderMoney = function () { return { formatMoney: function () { return "—"; } }; };`,
  },
};

const RECEIPT: DialogCase = {
  entry: "@/src/features/receipts/components/ReceiptDetailDialog",
  render: `h(Dialog.ReceiptDetailDialog, { receiptId: 61, open: true, onOpenChange: function () {} })`,
  detailPath: "/compras/recepciones/61/",
  success: {
    id: 61, folio: "RC-00061", tipo_origen: "OC", almacen_nombre: "PRODUCTO TERMINADO",
    fecha_recepcion: "2026-12-02", sucursal_nombre: "Matriz", proveedor_nombre: "ACME",
  },
  stubs: {
    "@/src/features/receipts/components/ReceiptDetailShell": textComponent("ReceiptDetailShell", "Contenido de la recepción"),
    "@/src/features/receipts/components/ReceiptHeaderActions": noComponent("ReceiptHeaderActions"),
  },
};

const SUPPLIER_RETURN: DialogCase = {
  entry: "@/src/features/supplier-returns/components/SupplierReturnDetailDialog",
  render: `h(Dialog.SupplierReturnDetailDialog, { returnId: 9, open: true, onOpenChange: function () {} })`,
  detailPath: "/compras/devoluciones-proveedor/9/",
  success: {
    id: 9, folio: "DEV-00009", estatus: "aplicada", fecha: "2026-12-02T14:00:00-06:00", usuario_nombre: "Usuario",
    proveedor_nombre: "ACME", recepcion_folio: "RC-00061", orden_compra: null, orden_compra_folio: null,
    almacen_nombre: "PRODUCTO TERMINADO", sucursal_nombre: "Matriz", motivo: "Prenda dañada", detalles: [],
  },
  stubs: {
    "@/src/features/supplier-returns/components/SupplierReturnPdfButton": noComponent("SupplierReturnPdfButton"),
    "@/src/features/wms-cancellations/components/WmsCancelDialog": noComponent("WmsCancelDialog"),
    "@/src/features/purchase-orders/hooks/usePurchaseAmountsVisibility": `exports.usePurchaseAmountsVisibility =
      function () { return { canSeeAmounts: false, isResolved: true }; };`,
  },
};

const DIGITAL_STOCK: DialogCase = {
  entry: "@/src/features/digital-stock/components/DigitalStockDetailDialog",
  render: `h(Dialog.DigitalStockDetailDialog, {
    target: { fila: { variante_id: 12, sku: "SKU-12", nombre: "Playera", activo: true }, sucursal: undefined },
    open: true, onOpenChange: function () {}, module: "sales", pedidoOrigin: "sales-digital-stock",
  })`,
  detailPath: "/ventas/stock-digital/12/",
  success: {},
  stubs: {},
};

const scripts = new Map<DialogCase, string>();

/** `responses`: lo que responde el detalle en cada petición, en orden; luego, 200. */
const mount = async (page: Page, dialog: DialogCase, responses: FakeResponse[]) => {
  const backend = { requests: 0 };
  let script = scripts.get(dialog);
  if (!script) {
    script = bundleForBrowser(["react", "react-dom/client", "@tanstack/react-query", "next-auth/react", dialog.entry], {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
      stubs: { ...COMMON_STUBS, ...dialog.stubs },
    });
    scripts.set(dialog, script);
  }
  const harness = `
    var React = window.__modules[0];
    var createRoot = window.__modules[1].createRoot;
    var query = window.__modules[2];
    var SessionProvider = window.__modules[3].SessionProvider;
    var Dialog = window.__modules[4];
    var h = React.createElement;
    var client = new query.QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
    });
    // Para provocar una relectura desde la prueba (\`invalidateQueries\`).
    window.__client = client;
    var session = {
      expires: "2099-01-01T00:00:00.000Z",
      user: { id: "1", role: "user", permissions: ["R-WMS-PICKING", "R-CONFIGURACION", "C-WMS-RECEPCIONES"] },
    };
    createRoot(document.getElementById("root")).render(
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(query.QueryClientProvider, { client: client }, ${dialog.render})));
  `;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${harness}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    const reply = ({ status, body }: FakeResponse) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.startsWith("/api/auth/")) return reply({ status: 200, body: {} });
    if (url.pathname === `/api/v1${dialog.detailPath}`) {
      backend.requests += 1;
      return reply(responses.shift() ?? { status: 200, body: dialog.success });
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

/** Con datos en pantalla, la siguiente lectura (invalidada) responde `next`. */
const refetchWith = async (page: Page, responses: FakeResponse[], next: FakeResponse) => {
  responses.push(next);
  await page.evaluate(() => (window as unknown as { __client: { invalidateQueries: () => Promise<void> } }).__client.invalidateQueries());
};
const retryButton = (page: Page) => page.getByRole("button", { name: "Reintentar" });
const RAW_TEXT = /Network Error|timeout of|Request failed with status code/;

test.describe("StockTransferDetailDialog", () => {
  const errorTitle = (page: Page) => page.getByText("Error al cargar el detalle del traspaso", { exact: true });
  const loaded = (page: Page) => page.getByText("PRODUCTO TERMINADO");

  test("un 503: Intenta de nuevo con Reintentar, que relee el detalle", async ({ page }) => {
    // El primer intento y el reintento automático fallan.
    const backend = await mount(page, TRANSFER, [serverError, serverError]);
    await expect(page.getByText("No se pudo cargar el traspaso. Intenta de nuevo.")).toBeVisible();
    expect(backend.requests).toBe(2);

    await retryButton(page).click();

    await expect(loaded(page)).toBeVisible();
    await expect(errorTitle(page)).toHaveCount(0);
    expect(backend.requests).toBe(3);
  });

  for (const status of [408, 429]) {
    test(`un ${status}: también ofrece Reintentar`, async ({ page }) => {
      await mount(page, TRANSFER, [{ status, body: {} }, { status, body: {} }]);
      await expect(errorTitle(page)).toBeVisible();
      await expect(retryButton(page)).toBeVisible();
    });
  }

  test("un 403: el motivo del backend, sin Reintentar y pedido una sola vez", async ({ page }) => {
    const backend = await mount(page, TRANSFER, [
      { status: 403, body: { detail: "No tienes permiso para consultar esta información." } },
    ]);
    await expect(page.getByText("No tienes permiso para consultar esta información.")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });

  test("un 403 sin motivo: el aviso de acceso de siempre", async ({ page }) => {
    const backend = await mount(page, TRANSFER, [{ status: 403, body: {} }]);
    await expect(page.getByText("No tienes acceso a este traspaso o ya no existe.")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });

  for (const [status, body, text] of [
    [400, { detail: "Parámetro inválido." }, "Parámetro inválido."],
    [409, { non_field_errors: ["El traspaso cambió."] }, "El traspaso cambió."],
  ] as const) {
    test(`un ${status}: el mensaje del backend, sin Reintentar y pedido una sola vez`, async ({ page }) => {
      const backend = await mount(page, TRANSFER, [{ status, body }]);
      await expect(page.getByText(text, { exact: true })).toBeVisible();
      await expect(page.getByText(RAW_TEXT)).toHaveCount(0);
      await expect(retryButton(page)).toHaveCount(0);
      expect(backend.requests).toBe(1);
    });
  }

  test("un 403 al releer con datos en pantalla: vacía el cuerpo y quita Revertir", async ({ page }) => {
    const responses: FakeResponse[] = [];
    const backend = await mount(page, TRANSFER, responses);
    await expect(loaded(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Revertir" })).toBeVisible();

    await refetchWith(page, responses, {
      status: 403,
      body: { detail: "No tienes permiso para consultar esta información." },
    });

    await expect(page.getByText("No tienes permiso para consultar esta información.")).toBeVisible();
    await expect(loaded(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Revertir" })).toHaveCount(0);
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(2);
  });

  test("un 404: el aviso fijo, sin Reintentar", async ({ page }) => {
    const backend = await mount(page, TRANSFER, [{ status: 404, body: { detail: "No encontrado." } }]);
    await expect(page.getByText("No tienes acceso a este traspaso o ya no existe.")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });

  test("Reintentar sin conexión: se ve el cargador, no un cuerpo vacío", async ({ page, context }) => {
    await mount(page, TRANSFER, [serverError, serverError]);
    await expect(retryButton(page)).toBeVisible();

    await context.setOffline(true);
    await retryButton(page).click();

    await expect(page.getByText("Cargando detalle del traspaso...")).toBeVisible();
    await expect(errorTitle(page)).toHaveCount(0);

    await context.setOffline(false);
    await expect(loaded(page)).toBeVisible();
  });
});

test.describe("PickingDetailByIdDialog", () => {
  test("un 503: Reintentar relee el surtido", async ({ page }) => {
    const backend = await mount(page, PICKING, [serverError, serverError]);
    await expect(page.getByText("No se pudo cargar el surtido. Intenta de nuevo.")).toBeVisible();

    await retryButton(page).click();

    await expect(page.getByText("Contenido del surtido")).toBeVisible();
    expect(backend.requests).toBe(3);
  });

  test("un 403: el motivo del backend, sin Reintentar y pedido una sola vez", async ({ page }) => {
    const backend = await mount(page, PICKING, [{ status: 403, body: { detail: "Sin acceso al surtido." } }]);
    await expect(page.getByText("Sin acceso al surtido.")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });

  test("Reintentar sin conexión: el cargador, no un error equivocado", async ({ page, context }) => {
    await mount(page, PICKING, [serverError, serverError]);
    await expect(retryButton(page)).toBeVisible();

    await context.setOffline(true);
    await retryButton(page).click();

    await expect(page.getByText("Cargando detalle del surtido...")).toBeVisible();
    await expect(page.getByText("No se pudo cargar el surtido", { exact: true })).toHaveCount(0);

    await context.setOffline(false);
    await expect(page.getByText("Contenido del surtido")).toBeVisible();
  });
});

test.describe("SupplierReturnDetailDialog", () => {
  const loaded = (page: Page) => page.getByText("Prenda dañada");
  const NO_ACCESS = "No tienes acceso a esta devolución o ya no existe.";

  test("un 403: el motivo del backend, sin Reintentar y pedido una sola vez", async ({ page }) => {
    const backend = await mount(page, SUPPLIER_RETURN, [
      { status: 403, body: { detail: "No tienes permiso para esta acción (R-WMS-RECEPCIONES)." } },
    ]);
    await expect(page.getByText("No tienes permiso para esta acción (R-WMS-RECEPCIONES).")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });

  test("un 403 sin motivo: el aviso de acceso de siempre", async ({ page }) => {
    const backend = await mount(page, SUPPLIER_RETURN, [{ status: 403, body: {} }]);
    await expect(page.getByText(NO_ACCESS)).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });

  test("un 403 al releer con datos en pantalla: vacía el cuerpo y quita Cancelar", async ({ page }) => {
    const responses: FakeResponse[] = [];
    const backend = await mount(page, SUPPLIER_RETURN, responses);
    await expect(loaded(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancelar" })).toBeVisible();

    await refetchWith(page, responses, { status: 403, body: { detail: "Sin acceso a devoluciones." } });

    await expect(page.getByText("Sin acceso a devoluciones.")).toBeVisible();
    await expect(loaded(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancelar" })).toHaveCount(0);
    expect(backend.requests).toBe(2);
  });
});

test.describe("DigitalStockDetailDialog", () => {
  test("un 400 con varios campos: sus mensajes unidos (rejectionMessage), pedido una sola vez", async ({ page }) => {
    const backend = await mount(page, DIGITAL_STOCK, [
      { status: 400, body: { sucursal: "No es una sucursal de tu empresa.", variante: ["SKU inactivo."] } },
    ]);
    await expect(page.getByText("No es una sucursal de tu empresa. · SKU inactivo.")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });
});

// El hook lo comparte con `QualityInspectionDialog` y la recepción de OC.
test.describe("ReceiptDetailDialog", () => {
  test("un 503: Reintentar relee la recepción", async ({ page }) => {
    const backend = await mount(page, RECEIPT, [serverError, serverError]);
    await expect(page.getByText("No se pudo cargar la recepción. Intenta de nuevo.")).toBeVisible();

    await retryButton(page).click();

    await expect(page.getByText("Contenido de la recepción")).toBeVisible();
    expect(backend.requests).toBe(3);
  });

  test("un 403: el motivo del backend, sin Reintentar y pedido una sola vez", async ({ page }) => {
    const backend = await mount(page, RECEIPT, [{ status: 403, body: { detail: "Sin acceso a recepciones." } }]);
    await expect(page.getByText("Sin acceso a recepciones.")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });
});

test.describe("PickingOrderDetailDialog", () => {
  test("un 503: Reintentar relee el pedido", async ({ page }) => {
    const backend = await mount(page, PEDIDO, [serverError, serverError]);
    await expect(page.getByText("No se pudo cargar el pedido. Intenta de nuevo.")).toBeVisible();
    expect(backend.requests).toBe(2);

    await retryButton(page).click();

    await expect(page.getByText("Destinatario de prueba")).toBeVisible();
    expect(backend.requests).toBe(3);
  });

  test("un 400: el mensaje del backend y pedido una sola vez", async ({ page }) => {
    const backend = await mount(page, PEDIDO, [{ status: 400, body: { permiso: "No tienes permiso para esta acción." } }]);
    await expect(page.getByText("No tienes permiso para esta acción.")).toBeVisible();
    await expect(retryButton(page)).toHaveCount(0);
    expect(backend.requests).toBe(1);
  });
});
