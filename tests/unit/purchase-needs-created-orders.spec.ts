import { expect, test, type Page } from "@playwright/test";
import {
  createdPurchaseOrders,
  type CreateOcFromNeedsResponse,
} from "@/src/features/purchase-needs/services/actions";
import { bundleForBrowser } from "./support/browserBundle";
import { session } from "./support/session";

/**
 * EC-1163: un lote de Necesidades que mezcla materia prima y producto terminado
 * crea dos OC. Monta `PurchaseNeedsView` REAL en Chromium, con su cliente HTTP y
 * TanStack Query; solo se simula la red.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var View = window.__modules[4].PurchaseNeedsView;
  var Toaster = window.__modules[5].Toaster;
  var Theme = window.__modules[6].Theme;
  var h = React.createElement;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  // Quien abre el detalle DESPUÉS, en esta misma pestaña: la misma consulta que su página.
  var usePurchaseOrder = window.__modules[7].usePurchaseOrder;
  function Detail() {
    var order = usePurchaseOrder(41).purchaseOrder;
    return h("p", { "data-testid": "detalle" }, order ? "recibidas " + order.piezas_recibidas : "cargando");
  }
  function DetailProbe() {
    var open = React.useState(false);
    return open[0] ? h(Detail) : h("button", { onClick: function () { open[1](true); } }, "Abrir detalle");
  }
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: window.__session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client },
        h(Theme, null, h(View), h(DetailProbe), h("div", { id: "toasts" }, h(Toaster))))));
`;

type Order = ReturnType<typeof order>;
const LABELS: Record<number, string> = { 1: "Borrador", 3: "Autorizada", 6: "Cancelada" };
const order = (id: number, tipo_compra: "MP" | "PT", estatus = 1, folio: string | null = null) => ({
  id,
  folio,
  estatus,
  estatus_label: LABELS[estatus],
  tipo_compra,
  tipo_compra_label: tipo_compra === "MP" ? "Materia prima" : "Producto terminado",
});
const response = (...orders: Order[]) => ({ orden_compra: orders[0], ordenes_compra: orders });

const group = (id: number, material_nombre: string) => ({
  material: id,
  variante: null,
  sku: null,
  material_nombre,
  material_codigo: `C-${id}`,
  unidad: "PZA",
  sucursal: 1,
  total_requerido: 5,
  pedidos: 1,
  fecha_mas_urgente: null,
  existencia: 0,
  en_transito: 0,
  proveedor_habitual: { id: 8, nombre: "EDER" },
  necesidades: [{ id: id * 10, cantidad: 5, pre_orden: 3, referencia: "P-1", fecha_requerida: null }],
});

/** `"lose"`: la petición se corta sin respuesta. */
type Reply = "lose" | Record<string, unknown>;

type NeedsReply = "fail" | ReturnType<typeof group>[];
const never = new Promise<NeedsReply>(() => {});

/** Respuesta de `GET /compras/ordenes/{id}/`; sin una, la orden no contesta (se corta). */
type DetailReply = { status: number; body: unknown };
const detail = (value: Order): DetailReply => ({ status: 200, body: { ...value, piezas_recibidas: "0.0000", recepciones: [] } });
const failure = (status: number): DetailReply => ({ status, body: { detail: "simulado" } });

let script: string | undefined;

const mount = async (
  page: Page,
  replies: Reply[],
  permissions: string[] = ["R-COMPRAS", "R-COMPRAS-OC", "C-COMPRAS-OC"],
) => {
  const sent: { key: string | undefined; body: string | null }[] = [];
  const backend = {
    details: {} as Record<number, DetailReply>,
    detailReads: 0,
    /** Respuesta de `agrupadas/`: grupos, un fallo o una promesa que la retiene. */
    needs: [group(1, "TELA"), group(2, "PLAYERA")] as NeedsReply | Promise<NeedsReply>,
    needsReads: 0,
  };
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/purchase-needs/components/PurchaseNeedsView",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/purchase-orders/hooks/usePurchaseOrder",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
      stubs: {
        "next/link": `exports.__esModule = true; exports.default = "a";`,
        "next/navigation": `
          window.__pushed = [];
          exports.usePathname = function () { return "/"; };
          exports.useSearchParams = function () { return new URLSearchParams(); };
          exports.useRouter = function () { return { push: function (href) { window.__pushed.push(href); } }; };
        `,
      },
    },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>window.__session = ${JSON.stringify(session(permissions))};</script>${inline(script)}${inline(HARNESS)}</body></html>`;
  // En el contexto y no en la página: un enlace abre OTRA pestaña.
  await page.context().route(`${ORIGIN}/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const reply = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/compras/ordenes/desde-necesidades/") {
      sent.push({ key: request.headers()["idempotency-key"], body: request.postData() });
      const next = replies.shift();
      if (next === undefined || next === "lose") return route.abort("internetdisconnected");
      return reply(next, 201);
    }
    const orderId = /^\/compras\/ordenes\/(\d+)\/$/.exec(path)?.[1];
    if (orderId) {
      backend.detailReads += 1;
      const next = backend.details[Number(orderId)];
      return next ? reply(next.body, next.status) : route.abort("internetdisconnected");
    }
    if (path === "/compras/necesidades/agrupadas/") {
      backend.needsReads += 1;
      const needs = await backend.needs;
      return needs === "fail" ? reply({ detail: "simulado" }, 500) : reply(needs);
    }
    if (path.startsWith("/terceros/")) return reply([{ id: 8, nombre: "EDER" }]);
    if (request.resourceType() !== "document") return reply({});
    if (path !== "/") return route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Detalle</h1>" });
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(ORIGIN);
  await expect.poll(async () => errors.length + (await page.getByText("TELA").count())).toBeGreaterThan(0);
  expect(errors).toEqual([]);
  return { sent, backend };
};

const notice = (page: Page) => page.getByRole("region", { name: /Se registraron 2 órdenes de compra/ });
const need = (page: Page, name: string) => page.getByRole("checkbox", { name: new RegExp(`pendientes de ${name}`) });
const needRow = (page: Page, name: string) => page.locator("#root li").filter({ has: need(page, name) });
const rows = (page: Page) => notice(page).getByRole("listitem");
const pushed = (page: Page) => page.evaluate(() => (window as unknown as { __pushed: string[] }).__pushed);
const createButton = (page: Page) => page.getByRole("button", { name: "Crear orden de compra" });
const retryButton = (page: Page) => page.getByRole("button", { name: "Reintentar envío" });

/** La pestaña recupera el foco (lo que escucha TanStack Query). */
const refocus = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

const createBatch = async (page: Page) => {
  await page.getByRole("checkbox", { name: /pendientes de TELA/ }).check();
  await page.getByRole("checkbox", { name: /pendientes de PLAYERA/ }).check();
  await createButton(page).click();
};

const loseThenRetry = async (page: Page) => {
  await createBatch(page);
  await expect(retryButton(page)).toBeVisible();
  await retryButton(page).click();
  await expect(retryButton(page)).toHaveCount(0);
};

test("createdPurchaseOrders: todas, y sin `ordenes_compra` la única", () => {
  const [mp, pt] = [order(41, "MP"), order(42, "PT")];
  const read = (value: unknown) => createdPurchaseOrders(value as CreateOcFromNeedsResponse).map((o) => o.id);
  expect(read(response(mp, pt))).toEqual([41, 42]);
  expect(read({ orden_compra: mp })).toEqual([41]);
  expect(read({ orden_compra: mp, ordenes_compra: [] })).toEqual([41]);
});

test.describe("una sola OC: como siempre", () => {
  test("se anuncia en borrador y se abre, sin aviso", async ({ page }) => {
    await mount(page, [response(order(41, "MP"))]);
    await createBatch(page);
    await expect(page.getByText("Orden de compra creada en borrador.")).toBeVisible();
    expect(await pushed(page)).toEqual(["/procurement/purchase-orders/41"]);
    await expect(notice(page)).toHaveCount(0);
  });

  test("un backend sin `ordenes_compra`: igual", async ({ page }) => {
    await mount(page, [{ orden_compra: order(41, "MP", 1, "OC-9") }]);
    await createBatch(page);
    await expect(page.getByText("Orden de compra OC-9 creada en borrador.")).toBeVisible();
    expect(await pushed(page)).toEqual(["/procurement/purchase-orders/41"]);
  });

  test("al reintentar, si ya se canceló lo dice y la abre", async ({ page }) => {
    await mount(page, ["lose", response(order(41, "MP", 6))]);
    await loseThenRetry(page);
    await expect(page.getByText("La orden de compra se registró, pero después fue cancelada.")).toBeVisible();
    expect(await pushed(page)).toEqual(["/procurement/purchase-orders/41"]);
    await expect(notice(page)).toHaveCount(0);
  });
});

test.describe("lote mixto: dos OC", () => {
  test("no navega; el aviso las lista, toma el foco y se cierra con el teclado", async ({ page }) => {
    await mount(page, [response(order(41, "MP"), order(42, "PT"))]);
    // La región viva existe ANTES del aviso, para que el lector lo anuncie.
    await expect(page.locator('#root [role="status"]').first()).toBeAttached();
    await createBatch(page);

    await expect(rows(page)).toHaveText([/^#41.*Materia prima.*Borrador$/, /^#42.*Producto terminado.*Borrador$/]);
    await expect(page.locator('[role="status"]').filter({ has: notice(page) })).toHaveCount(1);
    await expect(notice(page)).toBeFocused();
    expect(await pushed(page)).toEqual([]);
    // La selección y el proveedor se limpian: sin barra de acción.
    await expect(createButton(page)).toHaveCount(0);

    await page.keyboard.press("Tab");
    await expect(notice(page).getByRole("link", { name: /#41/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(notice(page).getByRole("link", { name: /#42/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Cerrar aviso" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(notice(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  });

  test("cada OC se abre en otra pestaña y el aviso sigue en esta", async ({ page }) => {
    await mount(page, [response(order(41, "MP"), order(42, "PT"))]);
    await createBatch(page);
    for (const id of [41, 42]) {
      const popup = page.context().waitForEvent("page");
      await notice(page).getByRole("link", { name: new RegExp(`#${id}`) }).click();
      const tab = await popup;
      await expect(tab).toHaveURL(`${ORIGIN}/procurement/purchase-orders/${id}`);
      await tab.close();
      await expect(rows(page)).toHaveCount(2);
    }
    // Actualizar o volver a seleccionar tampoco lo quita.
    await page.getByRole("button", { name: "Actualizar" }).click();
    await page.getByRole("checkbox", { name: /pendientes de TELA/ }).check();
    await expect(rows(page)).toHaveCount(2);
    expect(await pushed(page)).toEqual([]);
  });

  test("al volver a la pestaña muestra el estatus y el folio vigentes", async ({ page }) => {
    const { backend } = await mount(page, [response(order(41, "MP"), order(42, "PT"))]);
    backend.details = { 41: detail(order(41, "MP")), 42: detail(order(42, "PT")) };
    await createBatch(page);
    await expect(rows(page)).toHaveText([/#41.*Borrador/, /#42.*Borrador/]);
    await expect.poll(() => backend.detailReads).toBe(2);

    backend.details = { 41: detail(order(41, "MP", 3, "OC-9")), 42: detail(order(42, "PT", 6)) };
    await refocus(page);
    await expect(rows(page)).toHaveText([/^OC-9.*Autorizada/, /#42.*Cancelada/]);
    await expect(notice(page).getByRole("link", { name: /OC-9/ })).toHaveAttribute("target", "_blank");
  });

  test("si la lectura falla conserva el último estatus, sin toasts de error", async ({ page }) => {
    const { backend } = await mount(page, [response(order(41, "MP"), order(42, "PT"))]);
    backend.details = { 41: detail(order(41, "MP", 3, "OC-9")), 42: detail(order(42, "PT", 2)) };
    await createBatch(page);
    await expect(rows(page)).toHaveText([/OC-9.*Autorizada/, /#42.*Pendiente a confirmar/]);

    backend.details = { 41: failure(500), 42: failure(500) };
    for (const reads of [4, 6]) {
      await refocus(page);
      await expect.poll(() => backend.detailReads).toBe(reads);
    }
    await expect(rows(page)).toHaveText([/OC-9.*Autorizada/, /#42.*Pendiente a confirmar/]);
    await expect(notice(page).getByRole("link")).toHaveCount(2);
    await expect(page.locator("#toasts")).not.toContainText(/No se pudo/);
  });

  test("una orden eliminada (404) se dice y pierde su enlace", async ({ page }) => {
    const { backend } = await mount(page, [response(order(41, "MP"), order(42, "PT"))]);
    backend.details = { 41: failure(404), 42: detail(order(42, "PT")) };
    await createBatch(page);
    await expect(rows(page)).toHaveText([/^#41.*Ya no está disponible$/, /^#42.*Borrador$/]);
    await expect(notice(page).getByRole("link")).toHaveCount(1);
  });

  test("abrir el detalle lee el detalle REAL, no la respuesta del alta", async ({ page }) => {
    const { backend } = await mount(page, [response(order(41, "MP"), order(42, "PT"))]);
    await createBatch(page);
    await expect(rows(page)).toHaveText([/#41.*Borrador/, /#42.*Borrador/]);
    await expect.poll(() => backend.detailReads).toBe(2);
    // Aún no ha contestado ninguna lectura: la caché del detalle sigue vacía.
    await page.getByRole("button", { name: "Abrir detalle" }).click();
    await expect(page.getByTestId("detalle")).toHaveText("cargando");
    backend.details = { 41: detail(order(41, "MP")), 42: detail(order(42, "PT")) };
    // El foco no lanza otra lectura mientras la anterior siga en vuelo: se repite.
    await expect(async () => {
      await refocus(page);
      await expect(page.getByTestId("detalle")).toHaveText("recibidas 0.0000", { timeout: 500 });
    }).toPass({ timeout: 10_000 });
  });

  test("sin `R-COMPRAS-OC` las OC son texto, no se consultan y se dice de cuándo es el estatus", async ({ page }) => {
    const { backend } = await mount(page, [response(order(41, "MP"), order(42, "PT"))], ["R-COMPRAS", "C-COMPRAS-OC"]);
    await createBatch(page);
    await expect(rows(page)).toHaveText([/#41/, /#42/]);
    await expect(notice(page).getByRole("link")).toHaveCount(0);
    await expect(notice(page)).toContainText("El estatus es el que tenían al mostrarse este aviso.");
    await refocus(page);
    expect(backend.detailReads).toBe(0);
  });

  test("otro lote mixto reemplaza el aviso", async ({ page }) => {
    await mount(page, [response(order(41, "MP"), order(42, "PT")), response(order(51, "MP"), order(52, "PT"))]);
    await createBatch(page);
    await expect(rows(page)).toHaveText([/#41/, /#42/]);
    await createBatch(page);
    await expect(rows(page)).toHaveText([/#51/, /#52/]);
    await expect(notice(page)).toBeFocused();
  });

  const RETRIES: [string, Order, Order, RegExp[]][] = [
    ["las dos vivas", order(41, "MP"), order(42, "PT"), [/#41.*Borrador/, /#42.*Borrador/]],
    ["la primera cancelada", order(41, "MP", 6), order(42, "PT"), [/#41.*Cancelada/, /#42.*Borrador/]],
    ["la segunda cancelada", order(41, "MP", 3, "OC-7"), order(42, "PT", 6), [/OC-7.*Autorizada/, /#42.*Cancelada/]],
  ];
  for (const [name, mp, pt, expected] of RETRIES) {
    test(`al reintentar, ${name}: cada una con su estatus`, async ({ page }) => {
      const { sent } = await mount(page, ["lose", response(mp, pt)]);
      await loseThenRetry(page);
      await expect(rows(page)).toHaveText(expected);
      expect(await pushed(page)).toEqual([]);
      expect(sent).toHaveLength(2);
      expect(sent[1]).toEqual(sent[0]);
      // Ningún toast afirma que se acaban de crear en borrador ni que se cancelaron todas.
      await expect(page.locator("#toasts")).toContainText("Se registraron 2 órdenes de compra.");
      await expect(page.locator("#toasts")).not.toContainText(/borrador|cancelada/i);
    });
  }
});

test.describe("lo ya pedido no se vuelve a elegir", () => {
  const mixed = () => response(order(41, "MP"), order(42, "PT"));

  for (const [name, needs] of [
    ["tarda", never],
    ["falla", "fail"],
  ] as const) {
    test(`si la relectura ${name}, queda En OC, sin total y sin poder elegirse`, async ({ page }) => {
      const { backend } = await mount(page, [mixed()]);
      await expect(needRow(page, "TELA")).toContainText("5 PZA");
      backend.needs = needs;
      await createBatch(page);
      await expect(notice(page)).toBeVisible();
      await expect.poll(() => backend.needsReads).toBeGreaterThan(1);
      if (needs === "fail") await expect(page.locator("#toasts")).toContainText("No se pudo actualizar la información.");
      for (const material of ["TELA", "PLAYERA"]) {
        await expect(need(page, material)).toBeDisabled();
        await expect(needRow(page, material)).toContainText(/Total a pedir—/i);
        await expect(needRow(page, material)).not.toContainText("5 PZA");
      }
      await needRow(page, "TELA").getByRole("button", { name: "Ver 1" }).click();
      await expect(needRow(page, "TELA")).toContainText("En OC");
    });
  }

  test("una lectura anterior al alta que llega tarde no lo regresa a pendiente", async ({ page }) => {
    const { backend } = await mount(page, [mixed()]);
    let release: (value: NeedsReply) => void = () => {};
    backend.needs = new Promise<NeedsReply>((resolve) => (release = resolve));
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect.poll(() => backend.needsReads).toBe(2);
    backend.needs = never;
    await createBatch(page);
    await expect(need(page, "TELA")).toBeDisabled();

    const late = page.waitForResponse((r) => r.url().endsWith("/agrupadas/"));
    release([group(1, "TELA"), group(2, "PLAYERA")]);
    await (await late).finished();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    await expect(need(page, "TELA")).toBeDisabled();
    await expect(need(page, "PLAYERA")).toBeDisabled();
  });

  test("lo que no se pidió de un material sigue disponible", async ({ page }) => {
    const { backend } = await mount(page, [mixed()]);
    const tela = group(1, "TELA");
    tela.necesidades.push({ ...tela.necesidades[0], id: 11, referencia: "P-2" });
    backend.needs = [tela, group(2, "PLAYERA")];
    await page.getByRole("button", { name: "Actualizar" }).click();
    await needRow(page, "TELA").getByRole("button", { name: "Ver 2" }).click();
    await page.getByRole("checkbox", { name: "Seleccionar necesidad de P-1" }).check();
    await need(page, "PLAYERA").check();
    backend.needs = never;
    await createButton(page).click();
    await expect(notice(page)).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Seleccionar necesidad de P-1" })).toBeDisabled();
    await expect(needRow(page, "TELA")).toContainText(/Total a pedir—/i);
    await need(page, "TELA").check();
    await expect(page.getByText("1 necesidad de 1 material")).toBeVisible();
  });

  test("un reenvío con una OC cancelada no marca nada: manda la relectura", async ({ page }) => {
    const { backend } = await mount(page, ["lose", response(order(41, "MP", 6), order(42, "PT"))]);
    await createBatch(page);
    await expect(retryButton(page)).toBeVisible();
    // Al cancelarse la MP, la tela volvió a pendiente; la siguiente lectura falla.
    backend.needs = [group(1, "TELA")];
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(need(page, "PLAYERA")).toHaveCount(0);
    const reads = backend.needsReads;
    backend.needs = "fail";
    await retryButton(page).click();
    await expect(notice(page)).toBeVisible();
    await expect.poll(() => backend.needsReads).toBeGreaterThan(reads);
    await expect(need(page, "TELA")).toBeEnabled();
    await expect(needRow(page, "TELA")).toContainText("5 PZA");
  });

  test("una necesidad elegida que otra sesión compró no cuenta ni se envía", async ({ page }) => {
    const { backend, sent } = await mount(page, [response(order(42, "PT"))]);
    await need(page, "TELA").check();
    await need(page, "PLAYERA").check();
    await expect(page.getByText("2 necesidades de 2 materiales")).toBeVisible();
    backend.needs = [group(2, "PLAYERA")];
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(page.getByText("1 necesidad de 1 material")).toBeVisible();
    await createButton(page).click();
    await expect.poll(() => sent.length).toBe(1);
    expect(JSON.parse(sent[0].body!)).toEqual({ proveedor: 8, necesidades: [20] });
  });

  test("si todo lo elegido desaparece, la barra también", async ({ page }) => {
    const { backend } = await mount(page, []);
    await need(page, "TELA").check();
    await expect(createButton(page)).toBeVisible();
    backend.needs = [group(2, "PLAYERA")];
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(createButton(page)).toHaveCount(0);
  });
});
