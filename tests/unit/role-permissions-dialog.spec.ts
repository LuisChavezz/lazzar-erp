import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1158: el diálogo "Permisos del rol" guarda la lista COMPLETA, así que no
 * puede guardar nada que no se haya leído en esa apertura. Monta `RoleList`
 * REAL en Chromium, con su cliente HTTP y TanStack Query; solo se simula la red,
 * así que ningún `PUT` llega a un backend.
 */

const ORIGIN = "https://harness.test";
const API = `${ORIGIN}/api/v1`;

const HARNESS = `
  var React = window.__modules[0];
  var createRoot = window.__modules[1].createRoot;
  var query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var RoleList = window.__modules[4].default;
  var Toaster = window.__modules[5].Toaster;
  var Theme = window.__modules[6].Theme;
  var h = React.createElement;
  var client = new query.QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
  });
  window.__client = client;
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } };
  createRoot(document.getElementById("root")).render(
    h(SessionProvider, { session: session, refetchOnWindowFocus: false },
      h(query.QueryClientProvider, { client: client },
        h(Theme, null, h(RoleList), h(Toaster)))));
`;

interface HarnessWindow {
  __client: { invalidateQueries: (filters: { queryKey: unknown[] }) => Promise<void> };
}

interface FakeResponse {
  status: number;
  body: unknown;
}

const ok = (body: unknown): FakeResponse => ({ status: 200, body });
const assigned = (...permisos: number[]) => ok({ permisos });
const serverError: FakeResponse = { status: 500, body: { detail: "simulado" } };
const notFound: FakeResponse = { status: 404, body: { detail: "No encontrado." } };

const CATALOG = [
  { id: 1, nombre: "Ver ventas", modulo: "ventas" },
  { id: 2, nombre: "Borrar ventas", modulo: "ventas" },
  { id: 3, nombre: "Ver nómina", modulo: "rh" },
  { id: 4, nombre: "Editar nómina", modulo: "rh" },
].map((permission) => ({ ...permission, clave: `K-${permission.id}`, descripcion: "" }));

const ROLE = {
  id: 7,
  codigo: "VEN",
  nombre: "Vendedor",
  descripcion: "",
  permisos_count: 2,
  clave_departamento: null,
  estatus: "activo",
};

const LOAD_ERROR = "No se pudieron cargar los permisos";
const LOADING = "Cargando permisos";

let script: string | undefined;

const mount = async (page: Page) => {
  const backend = {
    catalog: ok(CATALOG) as FakeResponse | Promise<FakeResponse>,
    role: assigned(1, 2) as FakeResponse | Promise<FakeResponse>,
    /** Respuesta del guardado; una promesa la retiene. */
    save: ok({ status: "ok" }) as FakeResponse | Promise<FakeResponse>,
    /** Cuerpo de cada `PUT`, en orden. */
    puts: [] as unknown[],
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
      "@/src/features/roles/components/RoleList",
      "react-hot-toast",
      "@radix-ui/themes",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      env: { NEXT_PUBLIC_API_URL: API },
      stubs: { "next/link": `exports.__esModule = true; exports.default = "a";` },
    },
  );
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script>${script.replaceAll("</script", "<\\/script")}</script><script>${HARNESS}</script></body></html>`;
  await page.route(`${ORIGIN}/**`, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const reply = ({ status, body }: FakeResponse) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path.startsWith("/api/auth/")) return reply(ok({}));
    if (path === "/seguridad/roles/") return reply(ok([ROLE]));
    if (path === "/seguridad/permisos/") return reply(await backend.catalog);
    if (path === "/seguridad/roles/7/permisos/") {
      if (request.method() === "GET") return reply(await backend.role);
      if (backend.dropSave) return route.abort("internetdisconnected");
      backend.puts.push(request.postDataJSON());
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
const saveButton = (page: Page) => page.getByRole("button", { name: "Guardar permisos" });
const box = (page: Page, name: string) => dialog(page).getByRole("checkbox", { name });
const search = (page: Page) => page.getByPlaceholder("Buscar por módulo...");
const retry = (page: Page) => page.getByRole("button", { name: "Reintentar" });

const open = async (page: Page) => {
  await page.getByRole("button", { name: "Acciones del rol Vendedor" }).click();
  await page.getByText("Gestionar permisos").click();
  await expect(dialog(page)).toBeVisible();
};
const close = async (page: Page) => {
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
};
const refetchRole = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as HarnessWindow).__client.invalidateQueries({
      queryKey: ["roles", 7, "permissions"],
    }),
  );

/** Marcados en pantalla, por nombre. */
const expectChecked = async (page: Page, names: string[]) => {
  for (const { nombre } of CATALOG) {
    await expect(box(page, nombre)).toBeChecked({ checked: names.includes(nombre) });
  }
};
/** Sin formulario no hay `PUT` posible. */
const expectNoForm = async (page: Page) => {
  await expect(saveButton(page)).toHaveCount(0);
  await expect(dialog(page).getByRole("checkbox")).toHaveCount(0);
};

test.describe("carga fallida", () => {
  const cases = [
    { name: "los permisos del rol", role: true, catalog: false },
    { name: "el catálogo", role: false, catalog: true },
    { name: "ambos", role: true, catalog: true },
  ];
  for (const failing of cases) {
    test(`si falla la carga de ${failing.name}, no se puede guardar hasta reintentar`, async ({ page }) => {
      const backend = await mount(page);
      if (failing.role) backend.role = serverError;
      if (failing.catalog) backend.catalog = serverError;
      await open(page);
      await expect(page.getByText(LOAD_ERROR)).toBeVisible();
      await expectNoForm(page);

      backend.role = assigned(1, 2);
      backend.catalog = ok(CATALOG);
      await retry(page).click();
      await expectChecked(page, ["Ver ventas", "Borrar ventas"]);
      expect(backend.puts).toEqual([]);
    });
  }

  test("un 404 del rol tiene su mensaje y no ofrece reintentar", async ({ page }) => {
    const backend = await mount(page);
    backend.role = notFound;
    await open(page);
    await expect(page.getByText("Rol no disponible")).toBeVisible();
    await expect(retry(page)).toHaveCount(0);
    await expectNoForm(page);
  });

  test("un 403 no ofrece reintentar", async ({ page }) => {
    const backend = await mount(page);
    backend.role = { status: 403, body: { detail: "Sin permiso (backend)." } };
    await open(page);
    await expect(page.getByText("Sin permiso (backend).")).toBeVisible();
    await expect(retry(page)).toHaveCount(0);
    await expectNoForm(page);
  });

  test("sin conexión sigue cargando, y al volver la red aparecen los permisos reales", async ({
    page,
    context,
  }) => {
    const backend = await mount(page);
    // Una apertura previa deja el catálogo leído.
    await open(page);
    await expect(saveButton(page)).toBeVisible();
    await close(page);

    await context.setOffline(true);
    await open(page);
    await expect(page.getByText(LOADING)).toBeVisible();
    await expectNoForm(page);

    backend.role = assigned(3);
    await context.setOffline(false);
    await expectChecked(page, ["Ver nómina"]);
    expect(backend.puts).toEqual([]);
  });

  test("un catálogo vacío tiene su propio mensaje y no se puede guardar", async ({ page }) => {
    const backend = await mount(page);
    backend.catalog = ok([]);
    await open(page);
    await expect(page.getByText("El catálogo de permisos está vacío")).toBeVisible();
    await expect(page.getByText("No se encontraron módulos con ese criterio.")).toHaveCount(0);
    await expectNoForm(page);
  });
});

test.describe("selección", () => {
  test("el conteo dice cuántos oculta la búsqueda, y se guardan todos", async ({ page }) => {
    const backend = await mount(page);
    await open(page);
    await expect(page.getByText("2 permisos seleccionados", { exact: true })).toBeVisible();
    await search(page).fill("rh");
    await box(page, "Editar nómina").click();
    await expect(page.getByText("3 permisos seleccionados, 2 fuera de la búsqueda")).toBeVisible();
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.puts).toEqual([{ permisos: [1, 2, 4] }]);
  });

  test("un id fuera del catálogo se conserva y suma al total", async ({ page }) => {
    const backend = await mount(page);
    backend.role = assigned(1, 99);
    await open(page);
    await expect(page.getByText("2 permisos seleccionados", { exact: true })).toBeVisible();
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.puts).toEqual([{ permisos: [1, 99] }]);
  });

  test("un rol sin permisos se puede editar y guardar", async ({ page }) => {
    const backend = await mount(page);
    backend.role = assigned();
    await open(page);
    await expect(page.getByText("Ningún permiso seleccionado")).toBeVisible();
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await open(page);
    await box(page, "Ver nómina").click();
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.puts).toEqual([{ permisos: [] }, { permisos: [3] }]);
  });

  test("desmarcar todo en un rol cargado envía la lista vacía", async ({ page }) => {
    const backend = await mount(page);
    await open(page);
    await box(page, "Ver ventas").click();
    await box(page, "Borrar ventas").click();
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.puts).toEqual([{ permisos: [] }]);
  });
});

test.describe("reapertura", () => {
  test("muestra lo que cambió en el servidor y guardar no lo pierde", async ({ page }) => {
    const backend = await mount(page);
    await open(page);
    await expect(saveButton(page)).toBeVisible();
    await close(page);

    backend.role = assigned(1, 2, 3);
    await open(page);
    await expectChecked(page, ["Ver ventas", "Borrar ventas", "Ver nómina"]);
    await box(page, "Editar nómina").click();
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.puts).toEqual([{ permisos: [1, 2, 3, 4] }]);
  });

  for (const failing of ["role", "catalog"] as const) {
    test(`si falla la nueva lectura (${failing}), muestra el error y no la lista anterior`, async ({ page }) => {
      const backend = await mount(page);
      await open(page);
      await expect(saveButton(page)).toBeVisible();
      await close(page);
      backend[failing] = serverError;
      await open(page);
      await expect(page.getByText(LOAD_ERROR)).toBeVisible();
      await expectNoForm(page);
    });
  }

  test("si falla la lectura justo después de guardar, no vuelve la lista de antes", async ({ page }) => {
    const backend = await mount(page);
    await open(page);
    await box(page, "Editar nómina").click();
    backend.role = serverError;
    await saveButton(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await open(page);
    await expect(page.getByText(LOAD_ERROR)).toBeVisible();
    await expectNoForm(page);
  });

  test("una copia que sobrevive al cierre tampoco se muestra si falla la nueva lectura", async ({ page }) => {
    const backend = await mount(page);
    await open(page);
    await expect(saveButton(page)).toBeVisible();
    // Una relectura en vuelo mantiene la copia viva al cerrar y reabrir.
    let fail!: (response: FakeResponse) => void;
    backend.role = new Promise<FakeResponse>((resolve) => (fail = resolve));
    void refetchRole(page).catch(() => {});
    await close(page);
    await open(page);
    await expect(page.getByText(LOADING)).toBeVisible();
    await expectNoForm(page);
    fail(serverError);
    await expect(page.getByText(LOAD_ERROR)).toBeVisible();
    await expectNoForm(page);
    backend.role = assigned(3);
    await retry(page).click();
    await expectChecked(page, ["Ver nómina"]);
  });
});

test("un refetch fallido con el formulario abierto conserva lo editado", async ({ page }) => {
  const backend = await mount(page);
  await open(page);
  await box(page, "Editar nómina").click();
  backend.role = serverError;
  await refetchRole(page);
  await expect(page.getByText("No se pudieron actualizar los permisos del rol.")).toBeVisible();
  await expectChecked(page, ["Ver ventas", "Borrar ventas", "Editar nómina"]);
  await saveButton(page).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(backend.puts).toEqual([{ permisos: [1, 2, 4] }]);
});

test.describe("guardado", () => {
  test("mientras guarda no se edita, no se cierra y solo sale un PUT", async ({ page }) => {
    const backend = await mount(page);
    let finish!: (response: FakeResponse) => void;
    backend.save = new Promise<FakeResponse>((resolve) => (finish = resolve));
    await open(page);
    await expect(saveButton(page)).toBeVisible();
    // Dos clics en el mismo tick, antes de que React pinte el botón deshabilitado.
    await saveButton(page).evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(page.getByRole("button", { name: "Guardando..." })).toBeDisabled();
    for (const { nombre } of CATALOG) await expect(box(page, nombre)).toBeDisabled();

    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Cerrar diálogo" }).click();
    await page.getByRole("button", { name: "Cerrar", exact: true }).click();
    await page.mouse.click(2, 2);
    // Más que la animación de salida del diálogo.
    await page.waitForTimeout(400);
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Guardando..." })).toBeVisible();

    finish(ok({ status: "ok" }));
    await expect(dialog(page)).toHaveCount(0);
    expect(backend.puts).toEqual([{ permisos: [1, 2] }]);
  });

  const failures = [
    { name: "400", response: { status: 400, body: { permisos: { 0: ["Id inválido (backend)."] } } }, message: "Id inválido (backend)." },
    { name: "403", response: { status: 403, body: { detail: "Sin permiso (backend)." } }, message: "Sin permiso (backend)." },
    { name: "500", response: serverError, message: "No se pudieron actualizar los permisos" },
  ];
  for (const { name, response, message } of failures) {
    test(`un ${name} muestra el motivo y conserva la selección`, async ({ page }) => {
      const backend = await mount(page);
      backend.save = response;
      await open(page);
      await box(page, "Editar nómina").click();
      await saveButton(page).click();
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expectChecked(page, ["Ver ventas", "Borrar ventas", "Editar nómina"]);
      await expect(saveButton(page)).toBeEnabled();
      expect(backend.pageErrors).toEqual([]);

      backend.save = ok({ status: "ok" });
      await saveButton(page).click();
      await expect(dialog(page)).toHaveCount(0);
      expect(backend.puts).toEqual([{ permisos: [1, 2, 4] }, { permisos: [1, 2, 4] }]);
    });
  }

  test("sin conexión, guardar falla de inmediato y el diálogo se puede cerrar", async ({ page, context }) => {
    const backend = await mount(page);
    await open(page);
    await expect(saveButton(page)).toBeVisible();
    await context.setOffline(true);
    backend.dropSave = true;
    await saveButton(page).click();
    await expect(page.getByText("No se pudo conectar con el servidor.")).toBeVisible();
    await close(page);
    await context.setOffline(false);
    backend.dropSave = false;
    await page.waitForTimeout(300);
    expect(backend.puts).toEqual([]);
  });
});
