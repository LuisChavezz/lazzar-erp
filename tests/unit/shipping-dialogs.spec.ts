import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-992: "Nuevo envío" y el detalle de un envío cuando una relectura falla.
 * Monta `ShippingForm` y `ShippingDetailDialog` REALES en Chromium, con su
 * cliente HTTP y TanStack Query; solo se simula la red, así que nada llega a un
 * backend. Corre con `npm run test:unit`, sin dev server ni login.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;

/** `__show(id)` abre el detalle de ese envío como lo hace `ShippingView`. */
const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var ShippingForm = window.__modules[4].ShippingForm;
  var ShippingDetailDialog = window.__modules[5].ShippingDetailDialog;
  var h = React.createElement;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  window.__client = client;
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } };
  function App() {
    var detail = React.useState({ id: null, open: false });
    window.__show = function (id) {
      client.invalidateQueries({ queryKey: ["shipment-detail", id] });
      detail[1]({ id: id, open: true });
    };
    return h("main", null,
      h(ShippingForm),
      h(ShippingDetailDialog, {
        shipmentId: detail[0].id,
        open: detail[0].open,
        onOpenChange: function (open) { detail[1]({ id: detail[0].id, open: open }); },
      }));
  }
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client }, h(App))));
`;

interface HarnessWindow {
  __show: (id: number) => void;
  __client: {
    invalidateQueries: (filters: { queryKey: unknown[] }) => Promise<void>;
    setQueryData: (queryKey: unknown[], data: unknown) => void;
    getQueryData: (queryKey: unknown[]) => unknown;
  };
}

interface FakeResponse {
  status: number;
  body: unknown;
}

const ok = (body: unknown): FakeResponse => ({ status: 200, body });
const serverError: FakeResponse = { status: 500, body: { detail: "simulado" } };
const notFound: FakeResponse = { status: 404, body: { detail: "No encontrado." } };

const packing = (id: number) => ({
  id,
  folio: `PACK-${id}`,
  pedido: id,
  pedido_folio: `P-${id}`,
  cliente_nombre: "Cliente",
  sucursal: 1,
  sucursal_nombre: "Toneles",
  picking: id,
  picking_folio: `PICK-${id}`,
  almacen: 1,
  almacen_nombre: "APARTADOS",
  estado: "PENDIENTE",
});

/** `wms/packings/selector/` (EC-987): los candidatos, paginados. */
const selector = () =>
  ok({ count: 2, next: null, previous: null, results: [packing(1), packing(2)] });

/** `despachos/onboarding/?packing=&vista=detalle`: todo menos `packings`. */
const onboarding = (packingId: number | null) =>
  ok({
    envios: [],
    choferes: [],
    packing: packingId === null ? null : packing(packingId),
    embarque: null,
    despacho_detalle:
      packingId === null
        ? []
        : [
            {
              packing_detalle: 11,
              producto_nombre: "Playera",
              producto_variante_nombre: null,
              talla_nombre: "M",
              color_nombre: null,
              caja: 1,
              caja_numero: 1,
              cantidad_empacada: "3.0000",
              ya_despachado: false,
              disponible_para_despacho: true,
            },
          ],
  });

const shipment = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  estado: "ACTIVO",
  packing: id,
  envio: null,
  guia: `GUIA-${id}`,
  packing_folio: `PACK-${id}`,
  packing_estado: "PENDIENTE",
  pedido: 2000 + id,
  pedido_folio: `P-${id}`,
  cliente: 1,
  cliente_nombre: "Cliente",
  sucursal: 1,
  sucursal_nombre: "Toneles",
  tipo_envio: "PAQUETERIA",
  tipo_envio_display: "Paquetería",
  paqueteria_display: "DHL",
  fecha_creacion: "2026-11-30T10:00:00-06:00",
  usuario_nombre: "Ana",
  fecha_entrega: null,
  entregado_por: null,
  entregado_por_nombre: null,
  recibio: "",
  despacho_detalle: [],
  ...overrides,
});

let script: string | undefined;

const mount = async (page: Page) => {
  const backend = {
    /** Respuesta del selector; una promesa la retiene. */
    catalog: selector() as FakeResponse | Promise<FakeResponse>,
    scoped: onboarding(1),
    /** Respuesta del detalle por id; una promesa la retiene. */
    details: new Map<number, FakeResponse | Promise<FakeResponse>>([
      [1, ok(shipment(1))],
      [2, ok(shipment(2))],
    ]),
    deliver: ok(shipment(1)),
    requests: [] as string[],
  };
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/shipping/components/ShippingForm",
      "@/src/features/shipping/components/ShippingDetailDialog",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
      // Carga helpers ESM que el arnés no admite; aquí no hay enlaces que probar.
      stubs: { "next/link": `exports.__esModule = true; exports.default = "a";` },
    },
  );
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = ({ status, body }: FakeResponse) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.startsWith("/api/auth/")) return reply(ok({}));
    const path = url.pathname.replace("/api/v1", "");
    if (path === "/wms/packings/selector/") {
      backend.requests.push(`${request.method()} ${path}${url.search}`);
      return reply(await backend.catalog);
    }
    if (path.startsWith("/wms/despachos/")) {
      backend.requests.push(`${request.method()} ${path}${url.search}`);
      if (path === "/wms/despachos/onboarding/") return reply(backend.scoped);
      if (path.endsWith("/entregar/")) return reply(backend.deliver);
      const id = Number(path.match(/^\/wms\/despachos\/(\d+)\/$/)?.[1]);
      return reply((await backend.details.get(id)) ?? notFound);
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  // Un fallo al cargar el paquete dejaría la página vacía y sin explicación.
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(ORIGIN);
  expect(loadErrors).toEqual([]);
  return backend;
};

const countOf = (backend: { requests: string[] }, request: string) =>
  backend.requests.filter((entry) => entry === request).length;

/** Relee `queryKey` en la página, como una invalidación o una apertura con datos viejos. */
const invalidate = (page: Page, queryKey: unknown[]) =>
  page.evaluate(
    (key) => (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: key }),
    queryKey,
  );
const show = (page: Page, id: number) =>
  page.evaluate((shipmentId) => (window as unknown as HarnessWindow).__show(shipmentId), id);

test.describe("Nuevo envío", () => {
  const CATALOG = "GET /wms/packings/selector/?limit=50";
  const SCOPED = "GET /wms/despachos/onboarding/?packing=1&vista=detalle";
  const open = (page: Page) => page.getByRole("button", { name: "Nuevo envío" }).click();
  const choose = async (page: Page) => {
    await open(page);
    await page.getByText("PACK-1", { exact: true }).click();
    await expect(page.getByText("Lo que sale")).toBeVisible();
  };

  test("si falla la relectura al reabrir, sigue el catálogo ya cargado", async ({ page }) => {
    const backend = await mount(page);
    await open(page);
    await expect(page.getByText("PACK-1", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Sin montar, solo queda viejo, como al pasar los 10 s.
    await invalidate(page, ["shipping-onboarding"]);
    backend.catalog = serverError;
    const before = countOf(backend, CATALOG);
    await open(page);
    await expect.poll(() => countOf(backend, CATALOG)).toBe(before + 1);
    await page.waitForTimeout(300);
    await expect(page.getByText("PACK-1", { exact: true })).toBeVisible();
    await expect(page.getByText("No se pudieron cargar los embarques.")).toHaveCount(0);
  });

  test("si el catálogo nunca cargó, sí muestra el error", async ({ page }) => {
    const backend = await mount(page);
    backend.catalog = serverError;
    await open(page);
    await expect(page.getByText("No se pudieron cargar los embarques.")).toBeVisible();
  });

  test("un fallo pasajero conserva las líneas del embarque elegido", async ({ page }) => {
    const backend = await mount(page);
    await choose(page);
    backend.scoped = serverError;
    const before = countOf(backend, SCOPED);
    await invalidate(page, ["shipping-onboarding", 1]);
    expect(countOf(backend, SCOPED)).toBe(before + 1);
    await page.waitForTimeout(300);
    await expect(page.getByText("Lo que sale")).toBeVisible();
    await expect(page.getByText("No se pudieron cargar las líneas del embarque")).toHaveCount(0);
  });

  test("si el embarque ya no se puede enviar, sus líneas no se conservan", async ({ page }) => {
    const backend = await mount(page);
    await choose(page);
    backend.scoped = { status: 400, body: { packing: "Packing no encontrado o sin acceso." } };
    await invalidate(page, ["shipping-onboarding", 1]);
    // El mensaje del backend, no un texto fijo, y sin "Reintentar": respondería lo mismo.
    await expect(page.getByText("Este embarque ya no se puede enviar")).toBeVisible();
    await expect(page.getByText("Packing no encontrado o sin acceso.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    await expect(page.getByText("Lo que sale")).toHaveCount(0);

    // El selector ya no lo ofrece aunque su relectura todavía no responda: se
    // quitó de la búsqueda en caché.
    let release: (response: FakeResponse) => void = () => undefined;
    backend.catalog = new Promise((resolve) => {
      release = resolve;
    });
    const before = countOf(backend, CATALOG);
    await page.getByRole("button", { name: "Elegir otro embarque" }).click();
    await expect.poll(() => countOf(backend, CATALOG)).toBe(before + 1);
    await expect(page.getByText("PACK-2", { exact: true })).toBeVisible();
    await expect(page.getByText("PACK-1", { exact: true })).toHaveCount(0);
    release(ok({ count: 1, next: null, previous: null, results: [packing(2)] }));
    await expect(page.getByText("PACK-2", { exact: true })).toBeVisible();
  });
});

test.describe("detalle del envío", () => {
  const detail = (page: Page) => page.getByRole("dialog", { name: /Detalle de Envío/ });
  // El diálogo de la entrega se reconoce por su campo, único en la página.
  const recibio = (page: Page) => page.getByPlaceholder("Nombre de quien recibió la mercancía");

  for (const [name, response] of [
    ["404", notFound],
    ["403", { status: 403, body: { detail: "Sin permiso." } }],
  ] as const) {
    test(`un ${name} con la entrega abierta no la deja abierta en otro envío`, async ({ page }) => {
      const backend = await mount(page);
      await show(page, 1);
      await expect(detail(page)).toContainText("GUIA-1");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // Se reabre con lo que hay en caché mientras la relectura sigue en curso.
      let release: (value: FakeResponse) => void = () => undefined;
      backend.details.set(1, new Promise<FakeResponse>((resolve) => (release = resolve)));
      await show(page, 1);
      await page.getByRole("button", { name: "Entregar", exact: true }).click();
      await expect(recibio(page)).toBeVisible();
      release(response);
      await expect(page.getByText("No existe o no tienes acceso a él.")).toBeVisible();
      await expect(recibio(page)).toHaveCount(0);

      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await show(page, 2);
      await expect(detail(page)).toContainText("GUIA-2");
      await expect(recibio(page)).toHaveCount(0);

      // Tampoco reaparece sola en el mismo envío si vuelve a estar disponible.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      backend.details.set(1, ok(shipment(1)));
      await show(page, 1);
      await expect(detail(page)).toContainText("GUIA-1");
      await expect(recibio(page)).toHaveCount(0);
    });
  }

  test("entregar: la fila conserva sus totales y el detalle cambia aunque falle la relectura", async ({ page }) => {
    const backend = await mount(page);
    const row = { id: 1, estado: "ACTIVO", fecha_entrega: null, piezas: 50, lineas: 3, cajas: 2 };
    const listKey = ["shipments", "list", { limit: 20 }];
    await page.evaluate(
      ([key, data]) => (window as unknown as HarnessWindow).__client.setQueryData(key as unknown[], data),
      [listKey, { count: 1, results: [row] }] as const,
    );
    await show(page, 1);
    await page.getByRole("button", { name: "Entregar", exact: true }).click();
    await recibio(page).fill("Ana Pérez");

    const fecha_entrega = "2026-11-30T12:00:00-06:00";
    backend.deliver = ok(shipment(1, { fecha_entrega, recibio: "Ana Pérez" }));
    backend.details.set(1, serverError);
    const before = countOf(backend, "GET /wms/despachos/1/");
    await page.getByRole("button", { name: "Registrar entrega" }).click();
    await expect(recibio(page)).toHaveCount(0);
    await expect.poll(() => countOf(backend, "GET /wms/despachos/1/")).toBe(before + 1);

    await expect(detail(page)).toContainText("Ana Pérez");
    await expect(page.getByRole("button", { name: "Entregar", exact: true })).toHaveCount(0);
    const cached = await page.evaluate(
      (key) => (window as unknown as HarnessWindow).__client.getQueryData(key),
      listKey as unknown[],
    );
    expect(cached).toEqual({ count: 1, results: [{ ...row, fecha_entrega }] });
  });
});
