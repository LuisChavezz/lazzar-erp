import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1001: un error de render en la hoja "Documentos" del pedido no tumba la
 * página; se quita solo cuando llega otra entrega de documentos y "Reintentar"
 * la vuelve a pedir.
 *
 * Monta en Chromium la hoja REAL (`OrderDocumentsSheet`) con su hook REAL
 * (`usePedidoDocumentos`) y el TanStack Query instalado: así también falla si
 * la hoja deja de usar el límite o le pasa datos de otra consulta. Solo se
 * sustituyen la petición, los diálogos de detalle y `next/link`, que no carga
 * en este arnés (`STUBS`).
 *
 * `refetch()` se resuelve sin esperar a que la consulta avise a la página, que
 * es quien le pasa los documentos a la hoja por props. Ese aviso va en un
 * temporizador, y que gane o pierda contra el render de React depende del
 * navegador: aquí se retrasa para que siempre pierda.
 */

const STUBS = {
  // Carga helpers ESM, que el cargador no admite. Aquí nadie tiene acceso a
  // los enlaces, así que salen como texto.
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "@/src/features/orders/services/actions": `
    exports.getPedidoDocumentos = function () { return window.__request(); };
  `,
  "@/src/features/orders/components/orderDocumentDialogs": `
    exports.hasOrderDocumentDialog = function () { return false; };
    exports.getOrderDocumentRoute = function () { return null; };
  `,
  "@/src/features/orders/components/OrderDespachoCancelDialog": `
    exports.OrderDespachoCancelDialog = function () { return null; };
  `,
};

/**
 * La página del pedido: encabezado, selector de hojas, la hoja "Documentos" y
 * los toasts. `__server` decide la respuesta (`ok`, `fail`, o `hold`, que la
 * retiene hasta `__release`), y `__crashes` cuenta los renders que lanzaron
 * (los que registra `SectionErrorBoundary`).
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Toaster = window.__modules[4].Toaster;
  var Sheet = window.__modules[5].OrderDocumentsSheet;
  var usePedidoDocumentos = window.__modules[6].usePedidoDocumentos;
  var h = React.createElement;
  Query.notifyManager.setScheduler(function (callback) { setTimeout(callback, 50); });

  window.__docs = function (overrides) {
    return Object.assign({
      cotizaciones: [], ordenes_compra: [], pre_ordenes: [], ordenes_produccion: [], ordenes_bordado: [],
      ordenes_reflejante: [], ordenes_corte_manga: [], salidas_maquila: [], pickings: [], packings: [],
      despachos: [], envios: [], movimientos_inventario: [], facturas: [], cobros: []
    }, overrides);
  };
  // Con esta forma (no es una lista) la hoja real lanza en "Envíos".
  window.__broken = function () { return window.__docs({ envios: { length: 1 } }); };
  window.__server = { mode: "ok", docs: window.__broken() };
  window.__requests = 0;
  window.__request = function () {
    window.__requests += 1;
    var server = window.__server;
    if (server.mode === "fail") return Promise.reject(new Error("500"));
    if (server.mode === "ok") return Promise.resolve(server.docs);
    return new Promise(function (resolve) { window.__release = resolve; });
  };
  window.__crashes = 0;
  console.error = function (first) {
    if (first === "Error al mostrar la sección") window.__crashes += 1;
  };

  window.__client = new Query.QueryClient({ defaultOptions: { queries: { retryDelay: 1 } } });
  var pedido = { id: 2129, folio: "P-00001", estatus: 3, cliente_razon_social: "CLIENTE DE PRUEBA" };
  function App() {
    var sheet = React.useState("documents");
    var documentos = usePedidoDocumentos(2129, { enabled: sheet[0] === "documents" });
    return h("main", null,
      h("p", null, "Encabezado de la página"),
      h("button", { onClick: function () { sheet[1]("progress"); } }, "Avances"),
      h("button", { onClick: function () { sheet[1]("documents"); } }, "Documentos"),
      sheet[0] === "documents"
        ? h(Sheet, { pedido: pedido, documentos: documentos, onOpenDoc: function () {} })
        : h("p", null, "Contenido de Avances"),
      h(Toaster));
  }
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: null, refetchOnWindowFocus: false },
      h(Query.QueryClientProvider, { client: window.__client }, h(App))));
`;

type Docs = Record<string, unknown>;

interface HarnessWindow {
  __docs: (overrides?: Docs) => Docs;
  __broken: () => Docs;
  __server: { mode: "ok" | "fail" | "hold"; docs?: Docs };
  __release: (docs: Docs) => void;
  __requests: number;
  __crashes: number;
  __client: {
    invalidateQueries: (filters: { queryKey: unknown[] }) => Promise<void>;
    cancelQueries: (filters: { queryKey: unknown[] }) => Promise<void>;
    setQueryData: (queryKey: unknown[], data: Docs) => void;
  };
}

const ORIGIN = "http://harness.test";
const GENERIC = "Ocurrió un error al mostrarlos. El resto del pedido sigue disponible.";
const FAILED_ONCE = "No se pudieron volver a cargar los documentos. Intenta de nuevo.";
const FAILED_TWICE = "No se pudieron volver a cargar los documentos (2 intentos). Intenta de nuevo.";
const FALSE_TOAST = "Mostrando datos anteriores";
const PICKING = { id: 1, folio: "PICK-000029", estado: "Completado", almacen_actual: "APARTADOS" };

let script: string | undefined;

const mountPage = async (page: Page) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@/src/features/orders/components/OrderDocumentsSheet",
      "@/src/features/orders/hooks/usePedidoDocumentos",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  // Un fallo al cargar el paquete dejaría la página vacía y sin explicación.
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/`);
  expect(loadErrors).toEqual([]);
};

const notice = (page: Page) => page.getByText("No se pudieron mostrar los documentos");
const retryButton = (page: Page) => page.getByRole("button", { name: "Reintentar", exact: true });
const retryingButton = (page: Page) => page.getByRole("button", { name: "Reintentando..." });
const counts = (page: Page) =>
  page.evaluate(() => {
    const { __requests, __crashes } = window as unknown as HarnessWindow;
    return { requests: __requests, crashes: __crashes };
  });

/** Monta la página con una respuesta rota y espera el aviso. */
const mountBroken = async (page: Page) => {
  await mountPage(page);
  await expect(notice(page)).toBeVisible();
  await expect(retryButton(page)).toBeEnabled();
};

const serve = (page: Page, mode: "ok" | "fail" | "hold", docs: "good" | "broken" = "good") =>
  page.evaluate(
    ([nextMode, kind, picking]) => {
      const w = window as unknown as HarnessWindow;
      w.__server = {
        mode: nextMode as "ok" | "fail" | "hold",
        docs: kind === "good" ? w.__docs({ pickings: [picking] }) : w.__broken(),
      };
    },
    [mode, docs, PICKING] as const,
  );
const release = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as HarnessWindow;
    w.__release(w.__server.docs!);
  });

const expectRecovered = async (page: Page) => {
  await expect(page.getByText("PICK-000029")).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
};

test.describe("límite de error de la hoja Documentos (EC-1001)", () => {
  test("la hoja real pinta sus bloques dentro del límite: el error no sale de ella", async ({ page }) => {
    await mountBroken(page);
    expect((await counts(page)).crashes).toBe(1);
    await expect(page.getByText("Encabezado de la página")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Documentos del pedido P-00001" })).toBeVisible();
    await page.getByRole("button", { name: "Avances" }).click();
    await expect(page.getByText("Contenido de Avances")).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test("Reintentar usa la consulta de la hoja y solo remonta con la respuesta nueva", async ({ page }) => {
    await mountBroken(page);
    const before = await counts(page);
    await serve(page, "hold");
    await retryButton(page).click();
    // `isFetching`: con la petición en vuelo el botón se bloquea y nada se remonta.
    await expect(retryingButton(page)).toBeDisabled();
    expect(await counts(page)).toEqual({ requests: before.requests + 1, crashes: before.crashes });
    await release(page);
    await expectRecovered(page);
    // Ningún render intermedio con los datos anteriores.
    expect((await counts(page)).crashes).toBe(before.crashes);
  });

  test("al volver a la hoja, la relectura automática la recupera sin Reintentar", async ({ page }) => {
    await mountBroken(page);
    const before = await counts(page);
    await page.getByRole("button", { name: "Avances" }).click();
    await expect(page.getByText("Contenido de Avances")).toBeVisible();
    await serve(page, "hold");
    await page.getByRole("button", { name: "Documentos" }).click();
    // Vuelve con la caché rota (otro error), y la relectura ya salió.
    await expect(notice(page)).toBeVisible();
    await expect(retryingButton(page)).toBeVisible();
    expect(await counts(page)).toEqual({ requests: before.requests + 1, crashes: before.crashes + 1 });
    await release(page);
    await expectRecovered(page);
  });

  test("una invalidación con datos correctos la recupera sin Reintentar", async ({ page }) => {
    await mountBroken(page);
    await serve(page, "ok");
    await page.evaluate(() =>
      (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["pedido-documentos"] }),
    );
    await expectRecovered(page);
  });

  test("una escritura en caché la recupera sin pedir nada", async ({ page }) => {
    await mountBroken(page);
    const before = await counts(page);
    await page.evaluate((picking) => {
      const w = window as unknown as HarnessWindow;
      w.__client.setQueryData(["pedido-documentos", 2129], w.__docs({ pickings: [picking] }));
    }, PICKING);
    await expectRecovered(page);
    expect(await counts(page)).toEqual(before);
  });

  test("un reintento cancelado restaura los mismos datos: no remonta ni cuenta como fallo", async ({ page }) => {
    const cancelRetry = async () => {
      await serve(page, "hold");
      await retryButton(page).click();
      await expect(retryingButton(page)).toBeVisible();
      await page.evaluate(() =>
        (window as unknown as HarnessWindow).__client.cancelQueries({ queryKey: ["pedido-documentos"] }),
      );
      await expect(retryButton(page)).toBeEnabled();
      // Margen para un remontaje indebido (los avisos tardan 50 ms).
      await page.waitForTimeout(200);
    };
    await mountBroken(page);
    const { crashes } = await counts(page);
    await cancelRetry();
    expect((await counts(page)).crashes).toBe(crashes);
    await expect(page.getByText(GENERIC)).toBeVisible();

    // Tras un fallo, cancelar restaura ESE error: tampoco suma otro intento.
    await serve(page, "fail");
    await retryButton(page).click();
    await expect(page.getByText(FAILED_ONCE)).toBeVisible();
    await expect(retryButton(page)).toBeEnabled();
    await cancelRetry();
    expect((await counts(page)).crashes).toBe(crashes);
    await expect(page.getByText(FAILED_ONCE)).toBeVisible();
  });

  test("cada reintento fallido cambia el aviso, sin el toast de datos anteriores", async ({ page }) => {
    await mountBroken(page);
    const { crashes } = await counts(page);
    await serve(page, "fail");
    await expect(page.getByText(GENERIC)).toBeVisible();
    await retryButton(page).click();
    await expect(page.getByText(FAILED_ONCE)).toBeVisible();
    await expect(retryButton(page)).toBeEnabled();
    await retryButton(page).click();
    await expect(page.getByText(FAILED_TWICE)).toBeVisible();
    await expect(retryButton(page)).toBeEnabled();
    await page.waitForTimeout(200);
    await expect(page.getByText(FALSE_TOAST)).toHaveCount(0);
    expect((await counts(page)).crashes).toBe(crashes);

    // Tampoco sale después, al desmontar el aviso con la consulta aún en error.
    await page.getByRole("button", { name: "Avances" }).click();
    await expect(page.getByText("Contenido de Avances")).toBeVisible();
    await page.waitForTimeout(200);
    await expect(page.getByText(FALSE_TOAST)).toHaveCount(0);
  });

  test("con los documentos a la vista, un refetch fallido sí conserva su toast", async ({ page }) => {
    await mountBroken(page);
    await serve(page, "ok");
    await retryButton(page).click();
    await expectRecovered(page);
    await serve(page, "fail");
    await page.evaluate(() =>
      (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["pedido-documentos"] }),
    );
    await expect(page.getByText(FALSE_TOAST)).toBeVisible();
    await expect(page.getByText("PICK-000029")).toBeVisible();
  });

  test("si la respuesta sigue rota vuelve el aviso, y una idéntica también se vuelve a intentar", async ({ page }) => {
    await mountBroken(page);
    const { crashes } = await counts(page);
    await serve(page, "fail");
    await retryButton(page).click();
    await expect(page.getByText(FAILED_ONCE)).toBeVisible();
    await expect(retryButton(page)).toBeEnabled();
    await serve(page, "ok", "broken");
    await retryButton(page).click();
    await expect.poll(async () => (await counts(page)).crashes).toBe(crashes + 1);
    // Sí cargó: el aviso ya no habla de un reintento fallido.
    await expect(page.getByText(GENERIC)).toBeVisible();

    // Un error que no viene de los datos: la respuesta no cambia (TanStack
    // conserva su referencia), pero la hoja se recupera.
    await page.evaluate(() => {
      const w = window as unknown as HarnessWindow & { __format: typeof Intl.ListFormat.prototype.format };
      w.__format = Intl.ListFormat.prototype.format;
      Intl.ListFormat.prototype.format = () => {
        throw new Error("error ajeno a los datos");
      };
    });
    await serve(page, "ok");
    await retryButton(page).click();
    await expect.poll(async () => (await counts(page)).crashes).toBe(crashes + 2);
    await expect(retryButton(page)).toBeEnabled();
    await page.evaluate(() => {
      const w = window as unknown as HarnessWindow & { __format: typeof Intl.ListFormat.prototype.format };
      Intl.ListFormat.prototype.format = w.__format;
    });
    await retryButton(page).click();
    await expectRecovered(page);
  });
});
