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
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: window.__session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client },
        h(Theme, null, h(View), h("div", { id: "toasts" }, h(Toaster))))));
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

let script: string | undefined;

const mount = async (
  page: Page,
  replies: Reply[],
  permissions: string[] = ["R-COMPRAS", "R-COMPRAS-OC", "C-COMPRAS-OC"],
) => {
  const sent: { key: string | undefined; body: string | null }[] = [];
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/purchase-needs/components/PurchaseNeedsView",
      "react-hot-toast",
      "@radix-ui/themes",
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
    if (path === "/compras/necesidades/agrupadas/") return reply([group(1, "TELA"), group(2, "PLAYERA")]);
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
  return { sent };
};

const notice = (page: Page) => page.getByRole("region", { name: /Se registraron 2 órdenes de compra/ });
const rows = (page: Page) => notice(page).getByRole("listitem");
const pushed = (page: Page) => page.evaluate(() => (window as unknown as { __pushed: string[] }).__pushed);
const createButton = (page: Page) => page.getByRole("button", { name: "Crear orden de compra" });
const retryButton = (page: Page) => page.getByRole("button", { name: "Reintentar envío" });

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

  test("sin `R-COMPRAS-OC` las OC son texto", async ({ page }) => {
    await mount(page, [response(order(41, "MP"), order(42, "PT"))], ["R-COMPRAS", "C-COMPRAS-OC"]);
    await createBatch(page);
    await expect(rows(page)).toHaveText([/#41/, /#42/]);
    await expect(notice(page).getByRole("link")).toHaveCount(0);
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
