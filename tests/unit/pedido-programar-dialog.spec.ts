import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1161: "Programar pedido" guarda la lista COMPLETA, así que nunca puede
 * partir de una programación que no se leyó en esa apertura. Monta el diálogo
 * REAL en Chromium, con su cliente HTTP y TanStack Query; solo se simula la red
 * (ningún `PATCH` llega a un backend) y su dueño, que lo monta igual que
 * `OperationsOrderPanel`: con `key` por pedido y solo mientras hay uno elegido.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Dialog = window.__modules[4].PedidoProgramacionDialog;
  var Toaster = window.__modules[5].Toaster;
  var Theme = window.__modules[6].Theme;
  var h = React.createElement;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  window.__client = client;
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } };
  // La Mesa de Control es una ruta: Atrás y "Ver stock digital" la desmontan.
  history.replaceState(null, "", "/menu");
  history.pushState(null, "", "/operations/orders");
  function Panel() {
    var state = React.useState(null);
    window.__forceClose = function () { state[1](null); };
    return h(React.Fragment, null,
      [7, 8].map(function (id) {
        return h("button", { key: id, onClick: function () { state[1]({ id: id, folio: "P-" + id, cliente_razon_social: "Cliente", created_at: "2026-12-01T12:00:00Z" }); } }, "Programar P-" + id);
      }),
      state[0] && h(Dialog, {
        key: "schedule-" + state[0].id,
        open: true,
        onOpenChange: function (open) { if (!open) state[1](null); },
        order: state[0],
      }));
  }
  function App() {
    var path = React.useState(location.pathname);
    React.useEffect(function () {
      window.addEventListener("popstate", function () { path[1](location.pathname); });
    }, []);
    return path[0] === "/operations/orders" ? h(Panel) : h("p", null, "Otra pantalla");
  }
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client },
        h(Theme, null, h(App), h(Toaster)))));
`;

/** `next/link` sin router: cambia la URL y avisa, como una navegación de cliente. */
const LINK_STUB = `
  var React = require("react");
  exports.__esModule = true;
  exports.default = function Link(props) {
    return React.createElement("a", Object.assign({}, props, {
      onClick: function (event) {
        event.preventDefault();
        history.pushState(null, "", props.href);
        window.dispatchEvent(new Event("popstate"));
      },
    }));
  };
`;

interface HarnessWindow {
  __client: {
    invalidateQueries: (filters: { queryKey: unknown[] }) => Promise<void>;
    setQueryData: (queryKey: unknown[], data: unknown) => void;
  };
  __forceClose: () => void;
}

interface FakeResponse {
  status: number;
  body: unknown;
}

const ok = (body: unknown): FakeResponse => ({ status: 200, body });
const serverError: FakeResponse = { status: 500, body: { detail: "simulado" } };
const listRejection: FakeResponse = { status: 400, body: { programaciones: ["Rechazo de la lista (backend)."] } };

/** El contexto de `GET programar/` con `piezas` programadas a Embarque. */
const contexto = (
  piezas: number,
  { total = 10, talla = "M", destinos = ["EMBARQUE", "APARTADO"] }: { total?: number; talla?: string; destinos?: string[] } = {},
) => ({
  pedido_id: 7,
  folio: "P-7",
  almacen_surtido: "ALM-00",
  total_piezas: total,
  destinos_aplicables: destinos,
  programacion_conf: { programaciones: [{ destino: "EMBARQUE", cantidad: piezas, comentarios: "" }] },
  renglones: [
    {
      pedido_detalle_talla_id: 1,
      pedido_detalle_id: 1,
      producto: "Playera",
      color: "Azul",
      talla,
      sku: "SKU-1",
      variante_id: 55,
      es_muestra: false,
      cantidad: total,
      servicios: [],
      stock_disponible: 50,
      faltante: 0,
    },
  ],
});
const scheduled = (...args: Parameters<typeof contexto>) => ok(contexto(...args));
const sent = (cantidad: number) => ({
  programaciones: [{ destino: "EMBARQUE", cantidad, comentarios: null }],
});

/** Una respuesta retenida hasta llamar a `resolve`. */
const held = () => {
  let resolve!: (response: FakeResponse) => void;
  const response = new Promise<FakeResponse>((done) => (resolve = done));
  return { response, resolve };
};

let script: string | undefined;

const mount = async (page: Page) => {
  const backend = {
    read: scheduled(2) as FakeResponse | Promise<FakeResponse>,
    reads: 0,
    save: ok({}) as FakeResponse | Promise<FakeResponse>,
    /** Cuerpo de cada `PATCH`, en orden. */
    patches: [] as unknown[],
    /** Corta el guardado: `setOffline` no afecta a lo que responde `page.route`. */
    dropSave: false,
    pageErrors: [] as string[],
  };
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/orders/components/PedidoProgramacionDialog",
      "react-hot-toast",
      "@radix-ui/themes",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
      stubs: {
        "next/link": LINK_STUB,
        // Solo la fecha del encabezado: sin esto, el paquete pesa el triple.
        "date-fns": `exports.parseISO = String; exports.isValid = function () { return false; };`,
        "date-fns/locale": `exports.es = {};`,
      },
    },
  );
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = ({ status, body }: FakeResponse) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path.startsWith("/api/auth/")) return reply(ok({}));
    if (/^\/api\/v1\/ventas\/pedidos\/\d+\/$/.test(path)) return reply(ok({ id: 7, sucursal: 3 }));
    if (path === "/api/v1/ventas/pedidos/8/programar/") return reply(ok({ ...contexto(5), pedido_id: 8 }));
    if (path === "/api/v1/ventas/pedidos/7/programar/") {
      if (request.method() === "GET") {
        backend.reads += 1;
        return reply(await backend.read);
      }
      if (backend.dropSave) return route.abort("internetdisconnected");
      backend.patches.push(request.postDataJSON());
      return reply(await backend.save);
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  page.on("pageerror", (error) => backend.pageErrors.push(error.message));
  await page.goto(ORIGIN);
  expect(backend.pageErrors).toEqual([]);
  return backend;
};

const dialog = (page: Page) => page.getByRole("dialog");
const pieces = (page: Page) => page.locator('input[name="programaciones[0].cantidad"]');
const saveButton = (page: Page) => page.getByRole("button", { name: "Guardar programación" });
const saving = (page: Page) => page.getByRole("button", { name: "Guardando..." });
const retry = (page: Page) => page.getByRole("button", { name: "Reintentar" });
const closeX = (page: Page) => page.getByRole("button", { name: "Cerrar diálogo" });
const loading = (page: Page) => page.getByText("Cargando programación del pedido...");
const LOAD_ERROR = "Error al cargar el pedido";

const open = async (page: Page, id = 7) => {
  await page.getByRole("button", { name: `Programar P-${id}` }).click();
  await expect(dialog(page)).toBeVisible();
};
/** Abre con 2 piezas guardadas y captura 8. */
const openAndType = async (page: Page) => {
  await open(page);
  await expect(pieces(page)).toHaveValue("2");
  await pieces(page).fill("8");
};
/** Espera a que lo que quedó pendiente en la página se aplique. */
const settle = (page: Page) => page.waitForTimeout(300);
const refetch = (page: Page) =>
  page.evaluate(() => {
    void (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["pedido-programar"] });
  });
/** El dueño quita el diálogo sin pasar por su cierre. */
const forceClose = async (page: Page) => {
  await page.evaluate(() => (window as unknown as HarnessWindow).__forceClose());
  await expect(dialog(page)).toHaveCount(0);
};
/** Deja en caché una copia con 2 piezas, como la de una lectura anterior. */
const seedCopy = (page: Page) =>
  page.evaluate(
    (copy) => (window as unknown as HarnessWindow).__client.setQueryData(["pedido-programar", 7], copy),
    contexto(2),
  );

/** El formulario muestra las 8 vigentes y guardar las conserva. */
const expectCurrentAndSave = async (page: Page, backend: { patches: unknown[]; save: unknown }) => {
  await expect(pieces(page)).toHaveValue("8");
  backend.save = ok({});
  await saveButton(page).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(backend.patches.at(-1)).toEqual(sent(8));
};

test("A: reabrir justo después de guardar con la relectura fallida no muestra lo anterior", async ({ page }) => {
  const backend = await mount(page);
  await openAndType(page);
  const reread = held();
  backend.read = reread.response;
  await saveButton(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await open(page);
  reread.resolve(serverError);
  await expect(page.getByText(LOAD_ERROR)).toBeVisible();
  await expect(pieces(page)).toHaveCount(0);

  backend.read = scheduled(8);
  await retry(page).click();
  await expectCurrentAndSave(page, backend);
});

test.describe("B: una lectura anterior al guardado", () => {
  test("que responde después no llega a la siguiente apertura", async ({ page }) => {
    const backend = await mount(page);
    const save = held();
    const oldRead = held();
    backend.save = save.response;
    await openAndType(page);
    await saveButton(page).click();
    await expect.poll(() => backend.patches.length).toBe(1);

    // Aunque el diálogo desaparezca a medio guardado, reabrirlo espera al PATCH.
    backend.read = oldRead.response;
    await forceClose(page);
    await open(page);
    await settle(page);
    backend.read = scheduled(8);
    save.resolve(ok({}));
    await settle(page);
    oldRead.resolve(scheduled(2));
    await settle(page);
    // El guardado anterior no cerró este diálogo.
    await expect(dialog(page)).toBeVisible();
    await expectCurrentAndSave(page, backend);
  });

  test("con el formulario abierto se descarta al guardar", async ({ page }) => {
    const backend = await mount(page);
    await openAndType(page);
    const oldRead = held();
    backend.read = oldRead.response;
    await refetch(page);
    await expect.poll(() => backend.reads).toBe(2);
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    backend.read = scheduled(8);
    await open(page);
    oldRead.resolve(scheduled(2));
    await expectCurrentAndSave(page, backend);
  });

  test("el guardado de un formulario ya cerrado no cierra el diálogo de otro pedido", async ({ page }) => {
    const backend = await mount(page);
    const save = held();
    backend.save = save.response;
    await openAndType(page);
    await saveButton(page).click();
    await expect.poll(() => backend.patches.length).toBe(1);
    await forceClose(page);
    await open(page, 8);
    await expect(pieces(page)).toHaveValue("5");
    save.resolve(ok({}));
    await expect(page.getByText("Programación del pedido guardada")).toBeVisible();
    await settle(page);
    await expect(pieces(page)).toHaveValue("5");
  });
});

test("C: la relectura de un 400 que responde después de guardar no llega a la siguiente apertura", async ({ page }) => {
  const backend = await mount(page);
  await openAndType(page);
  const oldRead = held();
  backend.read = oldRead.response;
  backend.save = listRejection;
  await saveButton(page).click();
  await expect(page.getByText("Rechazo de la lista (backend).")).toBeVisible();
  await expect.poll(() => backend.reads).toBe(2);

  backend.save = ok({});
  const newRead = held();
  backend.read = newRead.response;
  await saveButton(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await open(page);
  oldRead.resolve(scheduled(2));
  await settle(page);
  await expect(pieces(page)).toHaveCount(0);
  newRead.resolve(scheduled(8));
  await expectCurrentAndSave(page, backend);
});

test.describe("D: salir de la pantalla durante el guardado y volver", () => {
  const exits = [
    {
      name: "con Atrás",
      leave: (page: Page) => page.goBack(),
      comeBack: (page: Page) => page.goForward(),
    },
    {
      name: "con «Ver stock digital»",
      leave: (page: Page) => page.getByRole("link", { name: "Ver stock digital" }).click(),
      comeBack: (page: Page) => page.goBack(),
    },
  ];
  for (const { name, leave, comeBack } of exits) {
    for (const withCopy of [false, true]) {
      test(`${name}${withCopy ? ", con una copia en caché" : ""}: espera al guardado y lee lo vigente`, async ({ page }) => {
        const backend = await mount(page);
        const save = held();
        backend.save = save.response;
        await openAndType(page);
        await expect(page.getByRole("link", { name: "Ver stock digital" })).toBeVisible();
        await saveButton(page).click();
        await expect.poll(() => backend.patches.length).toBe(1);
        const readsBefore = backend.reads;

        await leave(page);
        await expect(page.getByText("Otra pantalla")).toBeVisible();
        if (withCopy) await seedCopy(page);
        await comeBack(page);
        await open(page);
        await settle(page);
        await expect(loading(page)).toBeVisible();
        expect(backend.reads).toBe(readsBefore);

        backend.read = scheduled(8);
        save.resolve(ok({}));
        await expectCurrentAndSave(page, backend);
      });
    }
  }

  for (const how of ["X", "Escape"] as const) {
    test(`mientras espera se puede cerrar con ${how}, y al reabrir vuelve a esperar`, async ({ page }) => {
      const backend = await mount(page);
      const save = held();
      backend.save = save.response;
      await openAndType(page);
      await saveButton(page).click();
      await expect.poll(() => backend.patches.length).toBe(1);
      await page.goBack();
      await expect(page.getByText("Otra pantalla")).toBeVisible();
      await page.goForward();
      await open(page);
      await expect(loading(page)).toBeVisible();
      if (how === "X") await closeX(page).click();
      else await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);

      await open(page);
      await settle(page);
      await expect(loading(page)).toBeVisible();
      expect(backend.reads).toBe(1);
      backend.read = scheduled(8);
      save.resolve(ok({}));
      await expectCurrentAndSave(page, backend);
    });
  }

  test("si ese guardado falla, lee y muestra lo que sigue guardado", async ({ page }) => {
    const backend = await mount(page);
    const save = held();
    backend.save = save.response;
    await openAndType(page);
    await saveButton(page).click();
    await expect.poll(() => backend.patches.length).toBe(1);
    await page.goBack();
    await expect(page.getByText("Otra pantalla")).toBeVisible();
    await page.goForward();
    await open(page);
    await settle(page);
    expect(backend.reads).toBe(1);
    save.resolve(listRejection);
    await expect(pieces(page)).toHaveValue("2");
    expect(backend.reads).toBe(2);
  });
});

test.describe("guardado", () => {
  test("mientras guarda no se cierra ni se envía dos veces", async ({ page }) => {
    const backend = await mount(page);
    const save = held();
    backend.save = save.response;
    await openAndType(page);
    // Dos clics en el mismo tick, antes de que React pinte el botón deshabilitado.
    await saveButton(page).evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(saving(page)).toBeDisabled();
    await expect(pieces(page)).toBeDisabled();
    await page.keyboard.press("Escape");
    await closeX(page).click();
    await page.mouse.click(2, 2);
    await settle(page);
    await expect(saving(page)).toBeVisible();

    save.resolve(ok({}));
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.patches).toEqual([sent(8)]);
    expect(backend.pageErrors).toEqual([]);
  });

  for (const how of ["X", "Escape"] as const) {
    test(`un guardado fallido conserva lo capturado, no relee y se puede cerrar con ${how}`, async ({ page }) => {
      const backend = await mount(page);
      backend.save = serverError;
      await openAndType(page);
      await saveButton(page).click();
      await expect(page.getByText("No se pudo guardar la programación")).toBeVisible();
      await expect(saveButton(page)).toBeEnabled();
      await settle(page);
      await expect(pieces(page)).toHaveValue("8");
      await expect(loading(page)).toHaveCount(0);
      expect(backend.reads).toBe(1);
      if (how === "X") await closeX(page).click();
      else await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
    });
  }

  test("sin conexión falla de inmediato y no se envía al volver la red", async ({ page, context }) => {
    const backend = await mount(page);
    await openAndType(page);
    await context.setOffline(true);
    backend.dropSave = true;
    await saveButton(page).click();
    await expect(page.getByText("No se pudo guardar la programación")).toBeVisible();
    await closeX(page).click();
    await expect(dialog(page)).toHaveCount(0);
    backend.dropSave = false;
    await context.setOffline(false);
    await settle(page);
    expect(backend.patches).toEqual([]);
  });
});

test.describe("falla la lectura de la apertura", () => {
  const failures: {
    name: string;
    response: FakeResponse;
    /** Texto sin una copia en caché. */
    text: string;
    canRetry: boolean;
    /** Se distingue también con una copia en caché. */
    definitive?: boolean;
  }[] = [
    { name: "404", response: { status: 404, body: {} }, text: "Pedido no disponible", canRetry: false, definitive: true },
    { name: "403", response: { status: 403, body: { detail: "Motivo (backend)." } }, text: "Motivo (backend).", canRetry: false },
    { name: "400 de permiso", response: { status: 400, body: { permiso: "x" } }, text: "exclusiva de Mesa de Control", canRetry: false },
    {
      name: "400 no programable",
      response: { status: 400, body: { fecha_confirmacion: ["Confirma el pedido (backend)."] } },
      text: "Confirma el pedido (backend).",
      canRetry: false,
    },
    { name: "500", response: serverError, text: LOAD_ERROR, canRetry: true },
    { name: "429", response: { status: 429, body: {} }, text: LOAD_ERROR, canRetry: true },
  ];
  for (const { name, response, text, canRetry, definitive } of failures) {
    test(`${name}: su mensaje${canRetry ? " y Reintentar" : ", sin Reintentar"}`, async ({ page }) => {
      const backend = await mount(page);
      backend.read = response;
      await open(page);
      await expect(page.getByText(text)).toBeVisible();
      await expect(pieces(page)).toHaveCount(0);
      await expect(retry(page)).toHaveCount(canRetry ? 1 : 0);
      if (!canRetry) return;
      backend.read = scheduled(8);
      await retry(page).click();
      await expectCurrentAndSave(page, backend);
    });

    test(`${name} con una copia en caché: nunca la muestra`, async ({ page }) => {
      const backend = await mount(page);
      await seedCopy(page);
      backend.read = response;
      await open(page);
      await expect(page.getByText(definitive ? text : LOAD_ERROR)).toBeVisible();
      await expect(pieces(page)).toHaveCount(0);
      if (definitive) {
        await expect(retry(page)).toHaveCount(0);
        return;
      }
      backend.read = scheduled(8);
      await retry(page).click();
      await expectCurrentAndSave(page, backend);
    });
  }

  test("con una copia en caché, espera la lectura nueva y muestra lo vigente", async ({ page }) => {
    const backend = await mount(page);
    await seedCopy(page);
    const read = held();
    backend.read = read.response;
    await open(page);
    await expect(loading(page)).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver stock digital" })).toHaveCount(0);
    read.resolve(scheduled(8));
    await expectCurrentAndSave(page, backend);
  });
});

test("cerrar durante la lectura la aborta sin avisos, y reabrir lanza la suya", async ({ page }) => {
  const backend = await mount(page);
  const oldRead = held();
  backend.read = oldRead.response;
  await open(page);
  await expect.poll(() => backend.reads).toBe(1);
  await closeX(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await settle(page);
  await expect(page.getByRole("status")).toHaveCount(0);

  backend.read = scheduled(8);
  await open(page);
  oldRead.resolve(scheduled(2));
  await expect(pieces(page)).toHaveValue("8");
  // La abortada y la de esta apertura: ningún reintento.
  expect(backend.reads).toBe(2);
  await expectCurrentAndSave(page, backend);
});

test.describe("con el formulario abierto", () => {
  test("un 400 de la lista recalcula el contexto y conserva lo capturado", async ({ page }) => {
    const backend = await mount(page);
    await openAndType(page);
    backend.save = listRejection;
    backend.read = scheduled(2, { total: 6, talla: "XXL", destinos: ["APARTADO"] });
    await saveButton(page).click();
    await expect(page.getByText("Rechazo de la lista (backend).")).toBeVisible();
    await expect(page.getByText("Sobran 2")).toBeVisible();
    await expect(page.getByText("XXL 6")).toBeVisible();
    await expect(page.getByText("Este pedido ya no lleva Embarque.")).toBeVisible();
    await expect(pieces(page)).toHaveValue("8");
  });

  test("si esa relectura falla, conserva el formulario y lo capturado", async ({ page }) => {
    const backend = await mount(page);
    await openAndType(page);
    backend.save = listRejection;
    backend.read = serverError;
    await saveButton(page).click();
    await expect(page.getByText("Rechazo de la lista (backend).")).toBeVisible();
    // La lectura se reintenta una vez antes de fallar.
    await expect.poll(() => backend.reads).toBe(3);
    await settle(page);
    await expect(pieces(page)).toHaveValue("8");
    backend.save = ok({});
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.patches.at(-1)).toEqual(sent(8));
  });

  test("una relectura exitosa no reinicia lo capturado", async ({ page }) => {
    const backend = await mount(page);
    await openAndType(page);
    backend.read = scheduled(4);
    await refetch(page);
    await expect.poll(() => backend.reads).toBe(2);
    await settle(page);
    await expect(pieces(page)).toHaveValue("8");
  });
});
