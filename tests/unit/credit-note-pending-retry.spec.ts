import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1110: «Reintentar envío» con la clasificación propia de un módulo
 * (`classifyRetryError` de `usePendingCreate`) y el alta de nota de crédito.
 *
 * Monta los hooks REALES; solo se sustituyen los servicios de notas. `generic`
 * es `usePendingCreate` sin la opción (el camino de los otros nueve módulos) o
 * con un clasificador de prueba; `nota` es `useNotaCreditoPendingCreate`.
 */

const STUBS = {
  "@/src/features/credit-notes/services/actions": `
    exports.createNotaCredito = function (submission) { return window.__send(submission); };
    exports.getNotaCredito = function (id) { return window.__get(id); };
  `,
};

/**
 * Backend simulado: `window.__script` es la lista de respuestas del POST, en
 * orden: `"lose"` (sin respuesta), `{ ok: nota }` (201) o `{ status, data,
 * headers }` (un error con cuerpo). `window.__fresh` es la nota del GET.
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var usePendingCreate = window.__modules[3].usePendingCreate;
  var useNotaCreditoPendingCreate = window.__modules[4].useNotaCreditoPendingCreate;
  var AxiosError = window.__modules[5].AxiosError;
  var AxiosHeaders = window.__modules[5].AxiosHeaders;
  var Toaster = window.__modules[6].Toaster;
  var h = React.createElement;

  window.__sent = [];
  window.__script = [];
  window.__failed = [];
  window.__classified = [];
  window.__done = 0;
  window.__created = [];
  window.__fresh = null;
  window.__send = function (submission) {
    window.__sent.push({ key: submission.key, body: submission.body });
    var next = window.__script.shift() || "lose";
    if (next === "lose") return Promise.reject(new AxiosError("Network Error", "ERR_NETWORK"));
    if (next.ok) return Promise.resolve(next.ok);
    return Promise.reject(new AxiosError(String(next.status), "ERR_BAD_REQUEST", undefined, undefined, {
      status: next.status, statusText: "", headers: new AxiosHeaders(next.headers || {}),
      config: { headers: new AxiosHeaders() }, data: next.data
    }));
  };
  window.__get = function () {
    return window.__fresh ? Promise.resolve(window.__fresh) : Promise.reject(new AxiosError("Network Error", "ERR_NETWORK"));
  };

  var params = new URLSearchParams(location.search);
  var doc = params.get("doc");
  var mode = params.get("mode");

  function Generic() {
    var pc = usePendingCreate({
      mutationKey: ["prueba"],
      documento: "pago",
      send: window.__send,
      refresh: function () {},
      onCreated: function (d) { window.__created.push(d); },
      onFailed: function (error, meta) { window.__failed.push(meta); },
      onDone: function () { window.__done++; },
      classifyRetryError: mode === "custom" ? function (error, meta) {
        window.__classified.push(meta);
        if (window.__classifyMode === "throw") return Promise.reject(new Error("clasificador roto"));
        if (window.__classifyMode === "hold") {
          return new Promise(function (resolve) {
            window.__releaseClassify = function () { resolve(window.__customOutcome); };
          });
        }
        return Promise.resolve(window.__customOutcome);
      } : undefined,
    });
    window.__pc = pc;
    return h("div", null,
      h("p", { "data-testid": "state" }, pc.isBlocked ? "bloqueado" : "libre"),
      h("p", { "data-testid": "retrying" }, pc.isRetrying ? "reintentando" : "quieto"));
  }

  function Nota() {
    var pc = useNotaCreditoPendingCreate({ onDone: function () { window.__done++; } });
    window.__pc = pc;
    return h("p", { "data-testid": "state" }, pc.isBlocked ? "bloqueado" : "libre");
  }

  var client = new Query.QueryClient({ defaultOptions: { queries: { retry: false } } });
  window.__client = client;
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Query.QueryClientProvider, { client: client }, doc === "nota" ? h(Nota) : h(Generic), h(Toaster)));
`;

interface HarnessWindow {
  __sent: { key: string; body: string }[];
  __script: unknown[];
  __failed: unknown[];
  __classified: unknown[];
  __created: unknown[];
  __done: number;
  __fresh: unknown;
  __customOutcome: unknown;
  __classifyMode?: "throw" | "hold";
  __releaseClassify?: () => void;
  __client: { isMutating: (filters?: { mutationKey?: unknown[] }) => number };
  __pc: {
    isBlocked: boolean;
    lastAttempt: string | null;
    begin: (payload: unknown, meta: unknown) => { key: string; body: string } | null;
    markLost: () => void;
    clear: () => void;
    retry: () => Promise<string>;
  };
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (page: Page, query: string) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@/src/hooks/usePendingCreate",
      "@/src/features/credit-notes/hooks/useCreateNotaCredito",
      "axios",
      "react-hot-toast",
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
  await page.goto(`${ORIGIN}/?${query}`);
  await expect(page.getByTestId("state")).toHaveText("libre");
  expect(errors).toEqual([]);
};

/** El primer envío se pierde: queda pendiente con su clave. */
const loseFirstSubmit = (page: Page, meta: unknown) =>
  page.evaluate(async (meta) => {
    const w = window as unknown as HarnessWindow;
    const submission = w.__pc.begin({ total: "116.00" }, meta)!;
    w.__pc.markLost();
    return submission.key;
  }, meta);

const setScript = (page: Page, steps: unknown[]) =>
  page.evaluate((steps) => {
    (window as unknown as HarnessWindow).__script = steps;
  }, steps);

const retry = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__pc.retry());
const read = <K extends keyof HarnessWindow>(page: Page, key: K) =>
  page.evaluate((key) => (window as unknown as HarnessWindow)[key], key) as Promise<HarnessWindow[K]>;

const EMITIDA = { estatus: "Emitida", folio: "NC-9" };
const nota = (overrides: Record<string, unknown> = {}) => ({
  id: 16,
  folio: "NC-9",
  estatus: "Emitida",
  cfdi_uuid: null,
  cfdi_pendiente: false,
  ...overrides,
});

test.describe("usePendingCreate sin la opción: el camino de los demás módulos", () => {
  test("un 400 con nota_credito sigue siendo failed, como antes de EC-1110", async ({ page }) => {
    await open(page, "doc=generic&mode=none");
    await loseFirstSubmit(page, "lineas");
    await expect(page.getByTestId("state")).toHaveText("bloqueado");
    await setScript(page, [{ status: 400, data: { cfdi: ["x"], nota_credito: { id: 1, estatus: "Emitida" } } }]);
    expect(await retry(page)).toBe("failed");
    await expect(page.getByTestId("state")).toHaveText("libre");
    expect(await read(page, "__failed")).toEqual(["lineas"]);
    expect(await read(page, "__done")).toBe(0);
  });

  test("otro corte sigue pendiente y reenvía la MISMA clave", async ({ page }) => {
    await open(page, "doc=generic&mode=none");
    const key = await loseFirstSubmit(page, null);
    await setScript(page, ["lose"]);
    expect(await retry(page)).toBe("pending");
    await expect(page.getByTestId("state")).toHaveText("bloqueado");
    expect((await read(page, "__sent")).map((s) => s.key)).toEqual([key]);
  });
});

test.describe("usePendingCreate con classifyRetryError", () => {
  test("recibe el meta del envío; pending deja el envío pendiente con su texto", async ({ page }) => {
    await open(page, "doc=generic&mode=custom");
    await page.evaluate(() => {
      (window as unknown as HarnessWindow).__customOutcome = { kind: "pending", message: "Sigue sin saberse." };
    });
    await loseFirstSubmit(page, { estatus: "Emitida" });
    await setScript(page, [{ status: 400, data: { total: ["x"] } }]);
    expect(await retry(page)).toBe("pending");
    await expect(page.getByTestId("state")).toHaveText("bloqueado");
    expect(await page.evaluate(() => (window as unknown as HarnessWindow).__pc.lastAttempt)).toBe("Sigue sin saberse.");
    expect(await read(page, "__classified")).toEqual([{ estatus: "Emitida" }]);
    expect(await read(page, "__failed")).toEqual([]);
  });

  test("resolved cierra el alta con su texto y su duración", async ({ page }) => {
    await open(page, "doc=generic&mode=custom");
    await page.evaluate(() => {
      (window as unknown as HarnessWindow).__customOutcome = { kind: "resolved", message: "La nota existe.", duration: 20000 };
    });
    await loseFirstSubmit(page, null);
    await setScript(page, [{ status: 400, data: {} }]);
    expect(await retry(page)).toBe("resolved");
    await expect(page.getByTestId("state")).toHaveText("libre");
    await expect(page.getByText("La nota existe.")).toBeVisible();
    expect(await read(page, "__done")).toBe(1);
  });

  test("si el clasificador lanza, el envío sigue pendiente con su clave y se puede reintentar", async ({ page }) => {
    await open(page, "doc=generic&mode=custom");
    await page.evaluate(() => {
      (window as unknown as HarnessWindow).__classifyMode = "throw";
    });
    const key = await loseFirstSubmit(page, null);
    await setScript(page, [{ status: 400, data: {} }, { ok: { id: 9 } }]);
    expect(await retry(page)).toBe("pending");
    await expect(page.getByTestId("state")).toHaveText("bloqueado");
    await expect(page.getByTestId("retrying")).toHaveText("quieto");
    expect(await page.evaluate(() => (window as unknown as HarnessWindow).__pc.lastAttempt)).toBe(
      "No se pudo confirmar en qué quedó el envío. Vuelve a reintentarlo; no se registra dos veces.",
    );
    expect(await read(page, "__failed")).toEqual([]);
    // El candado del reenvío se soltó: el siguiente reintento sale, con la misma clave.
    expect(await retry(page)).toBe("created");
    expect((await read(page, "__sent")).map((s) => s.key)).toEqual([key, key]);
  });

  test("mientras clasifica, el reenvío sigue en vuelo: botón ocupado y diálogo sin cerrar", async ({ page }) => {
    await open(page, "doc=generic&mode=custom");
    await page.evaluate(() => {
      const w = window as unknown as HarnessWindow;
      w.__classifyMode = "hold";
      w.__customOutcome = { kind: "resolved", message: "La nota existe." };
    });
    await loseFirstSubmit(page, null);
    await setScript(page, [{ status: 400, data: {} }]);
    const pending = page.evaluate(() => (window as unknown as HarnessWindow).__pc.retry());
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as HarnessWindow).__releaseClassify)).toBe("function");
    await expect(page.getByTestId("retrying")).toHaveText("reintentando");
    expect(await page.evaluate(() => (window as unknown as HarnessWindow).__client.isMutating({ mutationKey: ["prueba"] }))).toBe(1);
    // Un segundo clic durante la clasificación no manda otro envío.
    expect(await retry(page)).toBe("pending");
    await page.evaluate(() => (window as unknown as HarnessWindow).__releaseClassify!());
    expect(await pending).toBe("resolved");
    await expect(page.getByTestId("retrying")).toHaveText("quieto");
    expect(await page.evaluate(() => (window as unknown as HarnessWindow).__client.isMutating({ mutationKey: ["prueba"] }))).toBe(0);
    expect((await read(page, "__sent")).length).toBe(1);
  });

  test("undefined deja la regla común", async ({ page }) => {
    await open(page, "doc=generic&mode=custom");
    await loseFirstSubmit(page, "m");
    await setScript(page, [{ status: 400, data: { total: ["x"] } }]);
    expect(await retry(page)).toBe("failed");
    expect(await read(page, "__failed")).toEqual(["m"]);
  });
});

test.describe("«Reintentar envío» de una nota de crédito", () => {
  test("201 con el timbrado pendiente: registrada, se cierra y manda a Conciliar", async ({ page }) => {
    await open(page, "doc=nota");
    const key = await loseFirstSubmit(page, EMITIDA);
    await setScript(page, [{ ok: nota({ cfdi_pendiente: true }) }]);
    expect(await retry(page)).toBe("created");
    await expect(page.getByTestId("state")).toHaveText("libre");
    await expect(page.getByText(/Conciliar con Facturama/)).toBeVisible();
    expect(await read(page, "__done")).toBe(1);
    expect((await read(page, "__sent")).map((s) => s.key)).toEqual([key]);
  });

  test("201 timbrada: registrada", async ({ page }) => {
    await open(page, "doc=nota");
    await loseFirstSubmit(page, EMITIDA);
    await setScript(page, [{ ok: nota({ cfdi_uuid: "AAAA-1111" }) }]);
    expect(await retry(page)).toBe("created");
    await expect(page.getByText("Nota de crédito emitida correctamente")).toBeVisible();
  });

  test("201 Cancelada: rechazo, el formulario sigue y el siguiente envío lleva otra clave", async ({ page }) => {
    await open(page, "doc=nota");
    const key = await loseFirstSubmit(page, EMITIDA);
    await setScript(page, [{ ok: nota({ estatus: "Cancelada" }) }]);
    expect(await retry(page)).toBe("failed");
    await expect(page.getByTestId("state")).toHaveText("libre");
    await expect(page.getByText("Facturama rechazó el timbrado; el saldo no cambió. Corrige y vuelve a emitir.")).toBeVisible();
    expect(await read(page, "__done")).toBe(0);
    const next = await page.evaluate(
      (meta) => (window as unknown as HarnessWindow).__pc.begin({ total: "100.00" }, meta)!.key,
      EMITIDA,
    );
    expect(next).not.toBe(key);
  });

  test("400 con nota_credito Emitida: se relee y se resuelve", async ({ page }) => {
    await open(page, "doc=nota");
    await loseFirstSubmit(page, EMITIDA);
    await page.evaluate((fresh) => {
      (window as unknown as HarnessWindow).__fresh = fresh;
    }, nota({ cfdi_uuid: "AAAA-1111" }));
    await setScript(page, [{ status: 400, data: { poliza: "No cuadra.", nota_credito: { id: 16, estatus: "Emitida" } } }]);
    expect(await retry(page)).toBe("resolved");
    await expect(page.getByTestId("state")).toHaveText("libre");
    await expect(page.getByText(/UUID AAAA-1111/)).toBeVisible();
    expect(await read(page, "__done")).toBe(1);
  });

  test("409 registro_duplicado de una emisión sigue pendiente; el siguiente reenvío la encuentra", async ({ page }) => {
    await open(page, "doc=nota");
    const key = await loseFirstSubmit(page, EMITIDA);
    await setScript(page, [
      { status: 409, data: ["Otra operación registró este mismo dato."], headers: { "x-error-code": "registro_duplicado" } },
      { ok: nota({ cfdi_uuid: "AAAA-1111" }) },
    ]);
    expect(await retry(page)).toBe("pending");
    await expect(page.getByTestId("state")).toHaveText("bloqueado");
    expect(await retry(page)).toBe("created");
    expect((await read(page, "__sent")).map((s) => s.key)).toEqual([key, key]);
  });

  test("400 de validación: failed, sin nota", async ({ page }) => {
    await open(page, "doc=nota");
    await loseFirstSubmit(page, EMITIDA);
    await setScript(page, [{ status: 400, data: { total: ["El total supera el saldo."] } }]);
    expect(await retry(page)).toBe("failed");
    await expect(page.getByText(/El total supera el saldo/)).toBeVisible();
  });
});
