import { expect, test, type Page, type Route } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * Asistente de Empaque: salir sin perder la captura, deshacer y recargar los
 * pendientes. Monta el `PackingForm` REAL en Chromium, con su cliente HTTP y
 * TanStack Query; solo se simula la red, así que nada llega a un backend. Sin
 * CSS: se prueba el comportamiento y el foco, no el aspecto. Corre con
 * `npm run test:unit`, sin dev server ni login.
 */

// HTTPS: cada caja usa `crypto.randomUUID`, que solo existe en un origen seguro.
const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api`;

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var PackingForm = window.__modules[3].PackingForm;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  createRoot(document.getElementById("root")).render(
    React.createElement(query.QueryClientProvider, { client: client }, React.createElement(PackingForm))
  );
`;

let script: string | undefined;

interface FakeResponse {
  status: number;
  body: unknown;
}

const ok = (body: unknown): FakeResponse => ({ status: 200, body });
const serverError: FakeResponse = { status: 500, body: { detail: "simulado" } };
const unavailable: FakeResponse = {
  status: 400,
  body: { picking: "Picking no encontrado o sin acceso." },
};
/** El backend rechaza el envío porque cambió lo pendiente de la prenda 11. */
const staleRejection: FakeResponse = {
  status: 400,
  body: { cajas: ["picking_detalle 11: las cajas suman 10.0000 y lo pendiente de empacar es 12.0000."] },
};

const picking = (id: number) => ({
  id,
  folio: `PICK-${id}`,
  pedido: id,
  pedido_folio: `P-${id}`,
  cliente_nombre: "Cliente",
  almacen_nombre: "PRODUCTO TERMINADO",
  almacen_actual_nombre: "EMBARQUE",
});

/** `wms/pickings/selector/` (EC-996): los surtidos por empacar, paginados. */
const catalog = (...ids: number[]) =>
  ok({ count: ids.length, next: null, previous: null, results: ids.map(picking) });

/** Pendientes de PICK-1: la prenda 11 (Playera) y la 12 (Gorra). */
const pending = (playera: number, gorra: number) =>
  ok({
    pickings: [],
    picking: picking(1),
    packing_detalle: [
      { picking_detalle: 11, producto_nombre: "Playera", pendiente: playera },
      { picking_detalle: 12, producto_nombre: "Gorra", pendiente: gorra },
    ].map(({ pendiente, ...line }) => ({
      ...line,
      producto_variante_nombre: null,
      color_nombre: null,
      talla_nombre: null,
      cantidad_asignada: "10",
      cantidad_pendiente_empacar: String(pendiente),
    })),
  });

const openWizard = async (page: Page) => {
  const backend = {
    catalog: catalog(1, 2),
    detail: pending(10, 4),
    // `null`: se corta la conexión sin respuesta.
    create: async (): Promise<FakeResponse | null> => ok({ id: 1 }),
    requests: { catalog: 0, detail: 0, ids: 0 },
    // Cada alta recibida: su `Idempotency-Key` y su cuerpo tal como viajó.
    creates: [] as { key: string | undefined; body: string | null }[],
  };
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@/src/features/packing/components/PackingForm",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
    },
  );
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, async (route: Route) => {
    const url = new URL(route.request().url());
    const reply = ({ status, body }: FakeResponse) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.endsWith("/wms/pickings/selector/")) {
      const ids = url.searchParams.get("ids");
      if (ids === null) {
        backend.requests.catalog += 1;
        return reply(backend.catalog);
      }
      // `?ids=` confirma lo ya elegido con los mismos candidatos.
      backend.requests.ids += 1;
      const wanted = ids.split(",").map(Number);
      const { status, body } = backend.catalog;
      const results = (body as { results?: { id: number }[] }).results ?? [];
      if (status !== 200) return reply(backend.catalog);
      const found = results.filter(({ id }) => wanted.includes(id));
      return reply(ok({ count: found.length, next: null, previous: null, results: found }));
    }
    if (url.pathname.endsWith("/wms/packings/onboarding/")) {
      backend.requests.detail += 1;
      return reply(backend.detail);
    }
    if (url.pathname.endsWith("/wms/packings/")) {
      const request = route.request();
      backend.creates.push({ key: request.headers()["idempotency-key"], body: request.postData() });
      const response = await backend.create();
      return response ? reply(response) : route.abort("connectionreset");
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
  // Un error de la página se ve tal cual, no como un elemento que no aparece.
  page.on("pageerror", (error) => console.error("Error en la página:", error.message));
  await page.goto(ORIGIN);
  await page.getByRole("button", { name: "Nuevo embarque" }).click();
  return backend;
};

const openStep2 = async (page: Page) => {
  const backend = await openWizard(page);
  await page.getByText("PICK-1", { exact: true }).click();
  await page.getByRole("button", { name: "Continuar a empacar" }).click();
  await expect(cell(page, "Playera", 1)).toHaveValue("10");
  return backend;
};

const wizard = (page: Page) => page.getByRole("dialog", { name: /Nuevo Embarque/ });
const confirmation = (page: Page) => page.getByRole("dialog", { name: "¿Descartar la captura?" });
const cell = (page: Page, garment: string, box: number) =>
  page.getByRole("textbox", { name: `Piezas de ${garment} en la caja ${box}` });
const weight = (page: Page, box: number) =>
  page.getByRole("textbox", { name: `Peso (kg) de la caja ${box}` });
const submit = (page: Page) => page.getByRole("button", { name: "Registrar embarque" });
const undo = (page: Page) => page.getByRole("button", { name: "Deshacer" });

/** Dos cajas: la Playera en la 1 y la Gorra en la 2, ambas con peso. */
const splitInTwoBoxes = async (page: Page) => {
  await page.getByRole("button", { name: "Agregar caja" }).click();
  await cell(page, "Gorra", 2).fill("4");
  await weight(page, 1).fill("5");
  await weight(page, 2).fill("1");
};

test("los Pasos 1 y 2 muestran dónde están hoy las prendas, no el almacén del surtido", async ({ page }) => {
  await openWizard(page);
  await expect(wizard(page).getByRole("button", { name: /^PICK-1 / })).toContainText("Cliente · EMBARQUE");
  await expect(wizard(page).getByText(/PRODUCTO TERMINADO/)).toHaveCount(0);
  await page.getByText("PICK-1", { exact: true }).click();
  await page.getByRole("button", { name: "Continuar a empacar" }).click();
  await expect(cell(page, "Playera", 1)).toHaveValue("10");
  await expect(wizard(page).getByText("EMBARQUE", { exact: true })).toBeVisible();
  await expect(wizard(page).getByText(/PRODUCTO TERMINADO/)).toHaveCount(0);
});

test.describe("salir del asistente", () => {
  test("sin cambios del usuario se cierra sin preguntar", async ({ page }) => {
    await openStep2(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("«Seguir empacando» conserva la captura y devuelve el foco a la celda", async ({ page }) => {
    await openStep2(page);
    await cell(page, "Playera", 1).fill("6");
    await page.keyboard.press("Escape");
    await confirmation(page).getByRole("button", { name: "Seguir empacando" }).click();
    await expect(confirmation(page)).toHaveCount(0);
    await expect(cell(page, "Playera", 1)).toHaveValue("6");
    await expect(cell(page, "Playera", 1)).toBeFocused();
  });

  test("«Descartar» al regresar enfoca el primer control del Paso 1", async ({ page }) => {
    await openStep2(page);
    await weight(page, 1).fill("5");
    await page.getByRole("button", { name: "Regresar" }).click();
    await confirmation(page).getByRole("button", { name: "Descartar" }).click();
    await expect(page.getByPlaceholder(/^Buscar surtido/)).toBeFocused();
  });

  test("«Descartar» al cerrar devuelve el foco al botón que abrió el asistente", async ({ page }) => {
    await openStep2(page);
    await weight(page, 1).fill("5");
    await page.keyboard.press("Escape");
    await confirmation(page).getByRole("button", { name: "Descartar" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Nuevo embarque" })).toBeFocused();
  });

  test("Escape en cuanto empieza el envío no cierra ni pregunta", async ({ page }) => {
    const backend = await openStep2(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    backend.create = async () => {
      await held;
      return { status: 400, body: { picking: "Error de prueba" } };
    };
    await weight(page, 1).fill("5");
    // Escape en la misma tarea en que React pinta "Registrando...", antes de
    // los efectos pasivos. Con `useEffect` en el Paso 2, el diálogo todavía no
    // sabría del envío y abriría la confirmación.
    await page.evaluate(() => {
      const observer = new MutationObserver(() => {
        if (!document.body.textContent?.includes("Registrando...")) return;
        observer.disconnect();
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
        document.body.dataset.escapeSent = "true";
      });
      observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await submit(page).click();
    await expect(page.locator("body")).toHaveAttribute("data-escape-sent", "true");
    await expect(page.getByRole("button", { name: "Registrando..." })).toBeVisible();
    await expect(confirmation(page)).toHaveCount(0);
    release();
    await expect(page.getByRole("alert")).toContainText("Error de prueba");
    await expect(weight(page, 1)).toHaveValue("5");
  });
});

test.describe("después de enviar", () => {
  // EC-1082: sin respuesta, el embarque queda PENDIENTE de «Reintentar envío»
  // (misma `Idempotency-Key`, mismo cuerpo) en vez de mandar a revisar el listado.
  const notice = /No llegó la respuesta del servidor: el embarque pudo haberse registrado/;
  const lostResponses: [string, FakeResponse | null][] = [
    ["se corta la conexión", null],
    ["responde un 502 ilegible", { status: 502, body: "<html>Bad Gateway</html>" }],
  ];
  for (const [name, response] of lostResponses) {
    test(`si ${name}, queda el aviso del envío pendiente y la captura`, async ({ page }) => {
      const backend = await openStep2(page);
      await weight(page, 1).fill("5");
      // El backend sí guardó el embarque: releer el surtido daría 400.
      backend.detail = unavailable;
      backend.create = async () => response;
      const before = { ...backend.requests };
      await submit(page).click();
      await expect(page.getByText(notice)).toBeVisible();
      // Tiempo para que una relectura, si la hubiera, llegue a la pantalla.
      await page.waitForTimeout(500);
      await expect(page.getByText(notice)).toBeVisible();
      await expect(weight(page, 1)).toHaveValue("5");
      await expect(page.getByText(/ya no está disponible/)).toHaveCount(0);
      expect(backend.requests).toEqual(before);
    });
  }

  test("«Reintentar envío» reusa la clave y el cuerpo, también tras cerrar y reabrir", async ({ page }) => {
    const backend = await openStep2(page);
    await weight(page, 1).fill("5");
    backend.create = async () => null;
    await submit(page).click();
    await expect(wizard(page).getByText(notice)).toBeVisible();
    await expect(submit(page)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Regresar" })).toBeDisabled();

    // Cerrar no pregunta «¿Descartar la captura?» (no se pierde nada) y volver
    // a abrir no pierde el envío.
    await page.keyboard.press("Escape");
    await expect(wizard(page)).toHaveCount(0);
    await expect(confirmation(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Nuevo embarque" }).click();
    await expect(wizard(page).getByText(notice)).toBeVisible();
    await expect(page.getByRole("button", { name: "Continuar a empacar" })).toBeDisabled();

    backend.create = async () => ok({ id: 9, estado: "PENDIENTE" });
    await wizard(page).getByRole("button", { name: "Reintentar envío" }).click();
    await expect(wizard(page)).toHaveCount(0);

    expect(backend.creates).toHaveLength(2);
    const [first, retry] = backend.creates;
    expect(first.key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(retry).toEqual(first);
    // Piezas enteras en el contenido; el peso tal cual.
    expect(JSON.parse(first.body ?? "{}")).toMatchObject({
      picking: 1,
      cajas: [
        {
          numero: 1,
          peso: "5",
          contenido: [
            { picking_detalle: 11, cantidad: "10" },
            { picking_detalle: 12, cantidad: "4" },
          ],
        },
      ],
    });
  });

  test("un pendiente fraccionario no se envía: lo explica y no recarga", async ({ page }) => {
    const backend = await openWizard(page);
    backend.detail = pending(2.5, 4);
    await page.getByText("PICK-1", { exact: true }).click();
    await page.getByRole("button", { name: "Continuar a empacar" }).click();
    const aviso = wizard(page).getByText(/Este surtido no se puede empacar: .*2\.5 piezas pendientes/);
    await expect(aviso).toBeVisible();
    await expect(wizard(page).getByText("Piezas fraccionarias")).toBeVisible();
    await weight(page, 1).fill("5");
    await expect(submit(page)).toBeDisabled();
    const before = { ...backend.requests };
    await page.waitForTimeout(300);
    expect(backend.creates).toHaveLength(0);
    expect(backend.requests).toEqual(before);
  });

  test("tras un 400 la clave se descarta: el siguiente envío lleva otra", async ({ page }) => {
    const backend = await openStep2(page);
    await weight(page, 1).fill("5");
    backend.create = async () => ({ status: 400, body: { picking: ["Error de prueba"] } });
    await submit(page).click();
    await expect(page.getByRole("alert")).toContainText("Error de prueba");
    backend.create = async () => ok({ id: 9, estado: "PENDIENTE" });
    await submit(page).click();
    await expect(wizard(page)).toHaveCount(0);
    expect(backend.creates).toHaveLength(2);
    expect(backend.creates[1].key).not.toBe(backend.creates[0].key);
  });

  test("al registrarlo no relee el surtido empacado, y el Paso 1 ya no lo ofrece", async ({ page }) => {
    const backend = await openStep2(page);
    await weight(page, 1).fill("5");
    backend.detail = unavailable;
    backend.catalog = catalog(2);
    const before = { ...backend.requests };
    await submit(page).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => backend.requests.catalog).toBe(before.catalog + 1);
    expect(backend.requests.detail).toBe(before.detail);

    await page.getByRole("button", { name: "Nuevo embarque" }).click();
    await expect(wizard(page).getByText("PICK-2", { exact: true })).toBeVisible();
    await expect(wizard(page).getByText("PICK-1", { exact: true })).toHaveCount(0);
  });
});

test.describe("volver al Paso 1", () => {
  test("cada regreso confirma de nuevo el surtido elegido; si ya no está, no deja avanzar", async ({ page }) => {
    const backend = await openStep2(page);
    const back = () => page.getByRole("button", { name: "Regresar" }).click();
    const next = page.getByRole("button", { name: "Continuar a empacar" });

    await back();
    await expect.poll(() => backend.requests.ids).toBe(1);
    await expect(next).toBeEnabled();
    await next.click();
    await expect(cell(page, "Playera", 1)).toBeVisible();

    // Ya no es candidato: la segunda confirmación no lo devuelve.
    backend.catalog = catalog(2);
    await back();
    await expect.poll(() => backend.requests.ids).toBe(2);
    await expect(page.getByText(/ya no está disponible para empacar/)).toBeVisible();
    await expect(next).toBeDisabled();
  });
});

test.describe("cajas", () => {
  test("Deshacer recupera las cajas hasta el siguiente cambio", async ({ page }) => {
    await openStep2(page);
    await splitInTwoBoxes(page);
    await page.getByRole("button", { name: "Quitar caja 2" }).click();
    await undo(page).click();
    await expect(cell(page, "Gorra", 2)).toHaveValue("4");
    await expect(weight(page, 2)).toHaveValue("1");

    await page.getByRole("button", { name: "Vaciar cajas" }).click();
    await expect(undo(page)).toBeVisible();
    await weight(page, 1).fill("7");
    await expect(undo(page)).toHaveCount(0);
  });

  test("Deshacer desaparece si la recarga trae otros pendientes", async ({ page }) => {
    const backend = await openStep2(page);
    await splitInTwoBoxes(page);
    await page.getByRole("button", { name: "Quitar caja 2" }).click();
    await expect(undo(page)).toBeVisible();
    backend.create = async () => staleRejection;
    backend.detail = pending(12, 0);
    await submit(page).click();
    await expect(page.getByText(/Ya están actualizadas/)).toBeVisible();
    await expect(undo(page)).toHaveCount(0);
  });

  test("una caja que solo lleva una prenda ya no pendiente queda vacía y bloquea", async ({ page }) => {
    const backend = await openStep2(page);
    await splitInTwoBoxes(page);
    backend.create = async () => staleRejection;
    backend.detail = pending(10, 0);
    await submit(page).click();
    await expect(page.getByText(/Ya están actualizadas/)).toBeVisible();
    await expect(page.getByText("Caja 2 vacía")).toBeVisible();
    await expect(submit(page)).toBeDisabled();
  });

  test("el consejo de una prenda incompleta siempre permite registrar", async ({ page }) => {
    await openStep2(page);
    await splitInTwoBoxes(page);
    await cell(page, "Gorra", 2).fill("3");
    await expect(
      page.getByText("Gorra: falta 1. Complétala, o déjala en 0 en todas las cajas y quita la caja 2."),
    ).toBeVisible();
    await cell(page, "Playera", 1).fill("");
    await expect(page.getByText("Gorra: falta 1. Complétala para registrar.")).toBeVisible();
  });
});

test.describe("recargar los pendientes", () => {
  test("si falla conserva la captura, bloquea y se desbloquea sola al reconectar", async ({ page }) => {
    const backend = await openStep2(page);
    await weight(page, 1).fill("5");
    backend.create = async () => staleRejection;
    backend.detail = serverError;
    await submit(page).click();
    await expect(page.getByText(/no se pudieron actualizar\. Tu captura sigue aquí/)).toBeVisible();
    await expect(weight(page, 1)).toHaveValue("5");
    await expect(submit(page)).toBeDisabled();

    // Sin tocar "Reintentar": TanStack Query relee al volver la conexión.
    backend.detail = pending(12, 4);
    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });
    await expect(page.getByText(/Ya están actualizadas/)).toBeVisible();
    await cell(page, "Playera", 1).fill("12");
    await expect(submit(page)).toBeEnabled();
  });

  test("el surtido rechazado sale del Paso 1 aunque falle la relectura del catálogo", async ({ page }) => {
    const backend = await openStep2(page);
    await weight(page, 1).fill("5");
    backend.create = async () => staleRejection;
    backend.detail = unavailable;
    backend.catalog = serverError;
    await submit(page).click();
    await page.getByRole("button", { name: "Elegir otro surtido" }).click();
    await expect(wizard(page).getByText("PICK-2", { exact: true })).toBeVisible();
    await expect(wizard(page).getByText("PICK-1", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continuar a empacar" })).toBeDisabled();
  });
});
