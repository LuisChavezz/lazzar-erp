import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1001: un error de render en la hoja "Documentos" del pedido no tumba la
 * página, y "Reintentar" vuelve a pedir los documentos antes de remontar.
 *
 * Monta el límite REAL en Chromium con el TanStack Query instalado, porque lo
 * delicado es el orden: `refetch()` se resuelve sin esperar a que la consulta
 * avise a la página, que es quien le pasa los documentos a la hoja por props.
 * Ese aviso va en un temporizador, y que gane o pierda contra el render de
 * React depende del navegador: aquí se retrasa para que siempre pierda.
 */

/**
 * La página: un encabezado, el selector de hojas y la hoja "Documentos", que
 * lanza mientras la respuesta diga `broken`. La primera respuesta está rota;
 * las siguientes las da la prueba con `__respond` / `__fail`. `__rendered` es
 * la versión de CADA intento de pintar la hoja (React repite los que lanzan).
 * `__transientFixed` simula un error que no venía de los datos.
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var Boundary = window.__modules[3].OrderDocumentsErrorBoundary;
  var h = React.createElement;
  Query.notifyManager.setScheduler(function (callback) { setTimeout(callback, 50); });
  window.__rendered = [];
  window.__requests = 0;
  function queryFn() {
    window.__requests += 1;
    if (window.__requests === 1) return Promise.resolve({ version: 1, broken: true });
    return new Promise(function (resolve, reject) {
      window.__respond = resolve;
      window.__fail = function () { reject(new Error("sin red")); };
    });
  }
  function Sheet(props) {
    window.__rendered.push(props.docs.version);
    if (props.docs.broken && !window.__transientFixed) throw new Error("documentos rotos");
    return h("p", null, "Documentos v" + props.docs.version);
  }
  function App() {
    var sheet = React.useState("documents");
    var query = Query.useQuery({ queryKey: ["docs"], queryFn: queryFn, retry: false });
    return h("main", null,
      h("h1", null, "Pedido P-00001"),
      h("button", { onClick: function () { sheet[1]("order"); } }, "Hoja Pedido"),
      sheet[0] === "order"
        ? h("p", null, "Contenido del pedido")
        : query.data && h(Boundary, { docs: query.data, refetch: query.refetch, isFetching: query.isFetching },
            h(Sheet, { docs: query.data })));
  }
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Query.QueryClientProvider, { client: new Query.QueryClient() }, h(App)));
`;

interface HarnessWindow {
  __rendered: number[];
  __requests: number;
  __transientFixed?: boolean;
  __respond: (docs: { version: number; broken: boolean }) => void;
  __fail: () => void;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mountBrokenSheet = async (page: Page) => {
  script ??= bundleForBrowser([
    "react",
    "react-dom/client",
    "@tanstack/react-query",
    "@/src/features/orders/components/OrderDocumentsErrorBoundary",
  ]);
  const html = `<!doctype html><html><body><div id="root"></div><script>${script}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
  await page.goto(`${ORIGIN}/`);
  await expect(page.getByText("No se pudieron mostrar los documentos")).toBeVisible();
};

const read = (page: Page, key: "__rendered" | "__requests") =>
  page.evaluate((name) => (window as unknown as HarnessWindow)[name], key);
const respond = (page: Page, docs: { version: number; broken: boolean }) =>
  page.evaluate((next) => (window as unknown as HarnessWindow).__respond(next), docs);

test.describe("límite de error de la hoja Documentos (EC-1001)", () => {
  test("el error se queda en la hoja: el encabezado y las demás hojas siguen", async ({ page }) => {
    await mountBrokenSheet(page);
    await expect(page.getByRole("heading", { name: "Pedido P-00001" })).toBeVisible();
    await page.getByRole("button", { name: "Hoja Pedido" }).click();
    await expect(page.getByText("Contenido del pedido")).toBeVisible();
    await expect(page.getByText("No se pudieron mostrar los documentos")).toHaveCount(0);
  });

  test("Reintentar vuelve a pedir y solo remonta con la respuesta nueva, nunca con la anterior", async ({ page }) => {
    await mountBrokenSheet(page);
    const before = (await read(page, "__rendered")) as number[];
    await page.getByRole("button", { name: "Reintentar" }).click();
    // Con la petición en vuelo, el aviso sigue y la hoja no se ha remontado.
    await expect(page.getByRole("button", { name: "Reintentando..." })).toBeDisabled();
    expect(await read(page, "__requests")).toBe(2);
    expect(await read(page, "__rendered")).toEqual(before);

    await respond(page, { version: 2, broken: false });
    await expect(page.getByText("Documentos v2")).toBeVisible();
    await expect(page.getByText("No se pudieron mostrar los documentos")).toHaveCount(0);
    const after = (await read(page, "__rendered")) as number[];
    expect(after.slice(before.length).every((version) => version === 2)).toBe(true);
  });

  test("si la petición falla, no remonta: el aviso sigue y se puede reintentar otra vez", async ({ page }) => {
    await mountBrokenSheet(page);
    const before = await read(page, "__rendered");
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("button", { name: "Reintentando..." })).toBeVisible();
    await page.evaluate(() => (window as unknown as HarnessWindow).__fail());
    await expect(page.getByRole("button", { name: "Reintentar" })).toBeEnabled();
    expect(await read(page, "__rendered")).toEqual(before);

    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("button", { name: "Reintentando..." })).toBeVisible();
    await respond(page, { version: 2, broken: false });
    await expect(page.getByText("Documentos v2")).toBeVisible();
  });

  test("si la respuesta sigue rota vuelve el aviso, y con la misma respuesta también se remonta", async ({ page }) => {
    await mountBrokenSheet(page);
    for (const version of [2, 2]) {
      await page.getByRole("button", { name: "Reintentar" }).click();
      await expect(page.getByRole("button", { name: "Reintentando..." })).toBeVisible();
      await respond(page, { version, broken: true });
      await expect(page.getByRole("button", { name: "Reintentar" })).toBeEnabled();
    }
    // Misma respuesta (TanStack conserva la referencia), pero el error ya pasó.
    await page.evaluate(() => {
      (window as unknown as HarnessWindow).__transientFixed = true;
    });
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("button", { name: "Reintentando..." })).toBeVisible();
    await respond(page, { version: 2, broken: true });
    await expect(page.getByText("Documentos v2")).toBeVisible();
  });
});
