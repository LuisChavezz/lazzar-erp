import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1163: cancelar una devolución a proveedor que el backend rechaza. Monta el
 * diálogo REAL (`WmsCancelDialog` con `supplierReturnCancelDialogContent`) en
 * Chromium, con su cliente HTTP y TanStack Query; solo se simula la red.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;

const HARNESS = `
  var React = window.__modules[0];
  var query = window.__modules[2];
  var Theme = window.__modules[3].Theme;
  var Toaster = window.__modules[4].Toaster;
  var Dialog = window.__modules[5].WmsCancelDialog;
  var content = window.__modules[6].supplierReturnCancelDialogContent({ id: 24, folio: "DVP-24" });
  var h = React.createElement;
  var client = new query.QueryClient();
  window.__invalidated = [];
  var invalidate = client.invalidateQueries.bind(client);
  client.invalidateQueries = function (filters) {
    window.__invalidated.push(filters.queryKey.join("/"));
    return invalidate(filters);
  };
  function App() {
    var open = React.useState(true);
    return h(Dialog, { content: content, open: open[0], onOpenChange: open[1] });
  }
  window.__modules[1].createRoot(document.getElementById("root")).render(
    h(query.QueryClientProvider, { client: client }, h(Theme, null, h(App), h(Toaster))));
`;

let script: string | undefined;

const cancelWith = async (page: Page, status: number, body: unknown) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@radix-ui/themes",
      "react-hot-toast",
      "@/src/features/wms-cancellations/components/WmsCancelDialog",
      "@/src/features/supplier-returns/utils/supplierReturnActions",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
    },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().endsWith("/compras/devoluciones-proveedor/24/cancelar/")
      ? route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(ORIGIN);
  expect(errors).toEqual([]);
  await page.getByRole("textbox").fill("Ya no se devuelve");
  await page.getByRole("button", { name: "Cancelar devolución" }).click();
};

const invalidated = (page: Page) =>
  page.evaluate(() => (window as unknown as { __invalidated: string[] }).__invalidated);

for (const [name, body, message] of [
  [
    "la OC ya tiene el saldo cerrado",
    { orden_compra: "La OC ya tiene el saldo cerrado: no se puede cancelar la devolución de material en cuarentena." },
    "La OC ya tiene el saldo cerrado: no se puede cancelar la devolución de material en cuarentena.",
  ],
  ["ya estaba cancelada", { estatus: "La devolución ya está cancelada." }, "La devolución ya está cancelada."],
] as const) {
  test(`${name}: cierra el diálogo, muestra el mensaje del backend y relee`, async ({ page }) => {
    await cancelWith(page, 400, body);
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await invalidated(page)).toEqual(expect.arrayContaining(["supplier-returns", "purchase-orders"]));
  });
}

test("un fallo del servidor deja el diálogo abierto con el motivo escrito", async ({ page }) => {
  await cancelWith(page, 500, {});
  await expect(page.getByText("Error al cancelar la devolución a proveedor")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveValue("Ya no se devuelve");
});
