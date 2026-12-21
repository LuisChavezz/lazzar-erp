import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1160: monta en Chromium la `WarehouseList` REAL (tabla, diálogo, formulario
 * y hooks) con la red sustituida. Regla de cada caso: la sucursal que se ve en
 * el select es la que se guarda, así que se revisan los dos a la vez.
 */

type BranchesMode = "ok" | "fail" | "hold";
interface Setup {
  branches?: number[];
  mode?: BranchesMode;
  /** Sucursal del workspace; `null` = sin sucursal. */
  workspace?: number | null;
  /**
   * Estado de la empresa de la sesión, con `useSessionCompany` sustituido (ver
   * `COMPANY_STUB`). Sin él, el hook real con la empresa 1 de la sesión.
   */
  company?: "loading" | "none" | "unknown" | "session-error";
}
interface HarnessWindow {
  __writes: { method: string; url: string; body: unknown }[];
  __net: { branches: number[]; mode: BranchesMode; warehouses: unknown[]; reject: unknown };
  __held: (() => void)[];
  __companyRetries: number;
  __client: { invalidateQueries: (filters: { queryKey: string[] }) => Promise<void> };
}

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "next/navigation": `
    exports.usePathname = function () { return "/config"; };
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
    exports.useSearchParams = function () { return new URLSearchParams(); };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle", retry: function () {} }; };
  `,
  "@/src/api/v1.api": `
    var axios = require("axios");
    var net = function () { return window.__net; };
    var branchRows = function () {
      return { data: net().branches.map(function (id) {
        return { id: id, codigo: "S" + id, nombre: "Sucursal " + id };
      }) };
    };
    var write = function (method) {
      return function (url, body) {
        window.__writes.push({ method: method, url: url, body: body });
        if (net().reject) {
          return Promise.reject(new axios.AxiosError("400", "ERR_BAD_REQUEST", {}, {}, { status: 400, data: net().reject }));
        }
        return Promise.resolve({ data: body });
      };
    };
    exports.v1_api = {
      get: function (url) {
        if (url.indexOf("/inventarios/almacenes/") === 0) return Promise.resolve({ data: net().warehouses });
        if (url.indexOf("/nucleo/mis-sucursales/") !== 0) return Promise.reject(new Error("Sin respuesta para " + url));
        if (net().mode === "fail") return Promise.reject(new Error("500"));
        if (net().mode === "hold") {
          return new Promise(function (resolve) { window.__held.push(function () { resolve(branchRows()); }); });
        }
        return Promise.resolve(branchRows());
      },
      post: write("POST"), put: write("PUT"), patch: write("PATCH"), delete: write("DELETE"),
    };
  `,
};

/**
 * `useSessionCompany` con su estado en `window.__company`. Su `retry` termina
 * con la empresa 1 confirmada, como una relectura que sale bien.
 */
const COMPANY_STUB = `
  var React = require("react");
  var listeners = new Set();
  var subscribe = function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; };
  var get = function () { return window.__company; };
  var retry = function () {
    window.__companyRetries += 1;
    window.__company = { status: "ready", companyId: 1 };
    listeners.forEach(function (listener) { listener(); });
  };
  exports.useSessionCompany = function () {
    var company = React.useSyncExternalStore(subscribe, get);
    var sync = { sync: "done", retrySync: function () {} };
    if (company.status === "unknown" || company.status === "session-error") {
      return Object.assign({ status: company.status, companyId: null, retry: retry }, sync);
    }
    return Object.assign({ status: company.status, companyId: company.companyId }, sync);
  };
  exports.useSessionCompanyId = function () { return exports.useSessionCompany().companyId; };
`;

const warehouse = (id: number, sucursal: number) => ({
  id_almacen: id,
  empresa: 1,
  sucursal,
  codigo: `ALM-${id}`,
  nombre: `ALMACEN ${id}`,
  estatus: "ACTIVO",
  permite_entrada: true,
});

const harness = ({ branches = [1, 2], mode = "ok", workspace = 2, company }: Setup) => `
  var React = window.__modules[0];
  var Query = window.__modules[2];
  var h = React.createElement;
  window.__writes = [];
  window.__held = [];
  window.__companyRetries = 0;
  window.__company = ${JSON.stringify({ status: company ?? "ready", companyId: company ? null : 1 })};
  window.__net = ${JSON.stringify({ branches, mode, warehouses: [warehouse(10, 1), warehouse(11, 2)], reject: null })};
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  window.__modules[7].useWorkspaceStore.setState({ selectedBranch: ${
    workspace === null ? "null" : `{ id: ${workspace}, codigo: "S${workspace}", nombre: "Sucursal ${workspace}" }`
  } });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", empresa: 1, permissions: [] } };
  window.__modules[1].createRoot(document.getElementById("root")).render(
    h(window.__modules[5].Theme, null,
      h(window.__modules[3].SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client },
          h(window.__modules[6].default), h(window.__modules[4].Toaster)))));
`;

const ORIGIN = "http://harness.test";
const scripts: Record<"real" | "stub", string | undefined> = { real: undefined, stub: undefined };

const open = async (page: Page, setup: Setup = {}) => {
  const kind = setup.company ? "stub" : "real";
  const script = (scripts[kind] ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/warehouses/components/WarehouseList",
      "@/src/features/workspace/store/workspace.store",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      stubs:
        kind === "stub"
          ? { ...STUBS, "@/src/features/workspace/hooks/useSessionCompany": COMPANY_STUB }
          : STUBS,
    },
  ));
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    script,
  )}${inline(harness(setup))}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/config`);
  await expect(page.getByRole("row", { name: /ALM-10/ })).toBeVisible();
};

const openEdit = async (page: Page) => {
  await page.getByRole("row", { name: /ALM-10/ }).getByRole("button").click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  await expect(name(page)).toHaveValue("ALMACEN 10");
};
const openCreate = async (page: Page) => {
  await page.getByRole("button", { name: "+ Nuevo Almacén" }).click();
  await expect(name(page)).toHaveValue("");
};

const name = (page: Page) => page.locator("input[name=nombre]");
const code = (page: Page) => page.locator("input[name=codigo]");
const branch = (page: Page) => page.locator("select[name=sucursal]");
const save = (page: Page) => page.locator("form button[type=submit]").click();
const clear = (page: Page) => page.getByRole("button", { name: "Limpiar", exact: true }).click();
const dialog = (page: Page) => page.getByRole("dialog");

/** Texto de la opción que el select MUESTRA (no el valor del formulario). */
const expectShown = (page: Page, text: string) =>
  expect
    .poll(() =>
      branch(page).evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.text ?? "(en blanco)"),
    )
    .toBe(text);

const writes = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__writes);
const setNet = (page: Page, patch: Partial<HarnessWindow["__net"]>) =>
  page.evaluate((next) => {
    Object.assign((window as unknown as HarnessWindow).__net, next);
  }, patch);
const refetch = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: [k] }), key);
/** Responde las peticiones de sucursales retenidas. */
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__held.splice(0).forEach((go) => go()));

const patch = (body: unknown) => [{ method: "PATCH", url: "/inventarios/almacenes/10/", body }];
const post = (body: unknown) => [{ method: "POST", url: "/inventarios/almacenes/", body }];

const saveNewName = async (page: Page) => {
  await name(page).fill("NUEVO");
  await save(page);
  await expect.poll(() => writes(page)).toEqual(patch({ nombre: "NUEVO" }));
  await expect(dialog(page)).toHaveCount(0);
};

test.describe("edición: cambiar solo el nombre envía solo el nombre", () => {
  test("las sucursales cargan", async ({ page }) => {
    await open(page);
    await openEdit(page);
    await expectShown(page, "S1 - Sucursal 1");
    await expect(branch(page)).toBeEnabled();
    await saveNewName(page);
  });

  test("la carga falla: la suya sigue a la vista y no se puede cambiar", async ({ page }) => {
    await open(page, { mode: "fail" });
    await openEdit(page);
    await expect(dialog(page)).toContainText("No se pudieron cargar las sucursales.");
    await expectShown(page, "Sucursal #1");
    await expect(branch(page)).toBeDisabled();
    await saveNewName(page);
  });

  test("llegan después de escribir", async ({ page }) => {
    await open(page, { mode: "hold" });
    await openEdit(page);
    await expect(dialog(page)).toContainText("Cargando sucursales...");
    await expectShown(page, "Sucursal #1");
    await expect(branch(page)).toBeDisabled();
    await name(page).fill("NUEVO");
    await release(page);
    await expect(branch(page)).toBeEnabled();
    await expectShown(page, "S1 - Sucursal 1");
    await saveNewName(page);
  });

  test("llegan después de solo entrar y salir de un campo", async ({ page }) => {
    await open(page, { mode: "hold" });
    await openEdit(page);
    await code(page).focus();
    await name(page).focus();
    await release(page);
    await expect(branch(page)).toBeEnabled();
    await expectShown(page, "S1 - Sucursal 1");
    await saveNewName(page);
  });

  test("cargan sin la suya: aparece como no disponible", async ({ page }) => {
    await open(page, { branches: [2] });
    await openEdit(page);
    await expectShown(page, "Sucursal #1 (no disponible)");
    await saveNewName(page);
  });

  for (const [label, setup, shown] of [
    ["y cargan", {}, "S1 - Sucursal 1"],
    ["y la carga falla", { mode: "fail" }, "Sucursal #1"],
    ["y cargan sin la suya", { branches: [2] }, "Sucursal #1 (no disponible)"],
  ] as const) {
    test(`sin sucursal en el workspace ${label}`, async ({ page }) => {
      await open(page, { ...setup, branches: "branches" in setup ? [...setup.branches] : undefined, workspace: null });
      await openEdit(page);
      await expectShown(page, shown);
      await saveNewName(page);
    });
  }

  test("la fila se quedó vieja: no regresa la sucursal que otro cambió", async ({ page }) => {
    await open(page);
    await openEdit(page);
    await setNet(page, { warehouses: [{ ...warehouse(10, 2), codigo: "OTRO" }, warehouse(11, 2)] });
    await refetch(page, "warehouses");
    await expect(page.locator("tbody")).toContainText("OTRO");
    await expectShown(page, "S1 - Sucursal 1");
    await saveNewName(page);
  });
});

test.describe("edición: la sucursal", () => {
  test("la lista la pierde con el formulario abierto, antes y después de «Limpiar»", async ({ page }) => {
    await open(page);
    await openEdit(page);
    await name(page).fill("BORRADOR");
    await setNet(page, { branches: [2] });
    await refetch(page, "branches");
    await expectShown(page, "Sucursal #1 (no disponible)");
    await clear(page);
    await expect(name(page)).toHaveValue("ALMACEN 10");
    await expectShown(page, "Sucursal #1 (no disponible)");
    await saveNewName(page);
  });

  test("la lista la pierde y se guarda sin «Limpiar»", async ({ page }) => {
    await open(page);
    await openEdit(page);
    await name(page).fill("NUEVO");
    await setNet(page, { branches: [2] });
    await refetch(page, "branches");
    await expectShown(page, "Sucursal #1 (no disponible)");
    await saveNewName(page);
  });

  test("cambiarla a propósito la envía, y solo a ella", async ({ page }) => {
    await open(page);
    await openEdit(page);
    await branch(page).selectOption("2");
    await expectShown(page, "S2 - Sucursal 2");
    await save(page);
    await expect.poll(() => writes(page)).toEqual(patch({ sucursal: 2 }));
  });

  test("se puede volver a la no disponible, y «Limpiar» también la devuelve", async ({ page }) => {
    await open(page, { branches: [2] });
    await openEdit(page);
    await branch(page).selectOption("2");
    await expectShown(page, "S2 - Sucursal 2");
    await branch(page).selectOption("1");
    await expectShown(page, "Sucursal #1 (no disponible)");
    await branch(page).selectOption("2");
    await clear(page);
    await expectShown(page, "Sucursal #1 (no disponible)");
    await saveNewName(page);
  });

  test("guardar sin cambios no envía nada, avisa y cierra", async ({ page }) => {
    await open(page);
    await openEdit(page);
    await expectShown(page, "S1 - Sucursal 1");
    await save(page);
    await expect(page.getByText("No hay cambios que guardar.")).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    expect(await writes(page)).toEqual([]);
  });

  test("«Reintentar» recupera el select sin perder lo escrito", async ({ page }) => {
    await open(page, { mode: "fail" });
    await openEdit(page);
    await name(page).fill("NUEVO");
    await setNet(page, { mode: "ok" });
    await dialog(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(branch(page)).toBeEnabled();
    await expect(dialog(page)).not.toContainText("No se pudieron cargar");
    await expectShown(page, "S1 - Sucursal 1");
    await expect(name(page)).toHaveValue("NUEVO");
    await saveNewName(page);
  });
});

const NEW = { codigo: "ALM-", nombre: "ALTA" };
const expectBlocked = async (page: Page) => {
  await save(page);
  await expect(dialog(page)).toContainText("La sucursal es requerida");
  expect(await writes(page)).toEqual([]);
};

test.describe("alta", () => {
  test("la del workspace, si está en la lista", async ({ page }) => {
    await open(page);
    await openCreate(page);
    await expectShown(page, "S2 - Sucursal 2");
    await name(page).fill("ALTA");
    await save(page);
    await expect.poll(() => writes(page)).toEqual(post({ sucursal: 2, ...NEW }));
    await expect(dialog(page)).toHaveCount(0);
  });

  test("la del workspace no está en la lista: hay que elegir", async ({ page }) => {
    await open(page, { branches: [1] });
    await openCreate(page);
    await expectShown(page, "Seleccionar...");
    await name(page).fill("ALTA");
    await expectBlocked(page);
    await branch(page).selectOption("1");
    await expectShown(page, "S1 - Sucursal 1");
    await save(page);
    await expect.poll(() => writes(page)).toEqual(post({ sucursal: 1, ...NEW }));
  });

  test("sin sucursal en el workspace: hay que elegir", async ({ page }) => {
    await open(page, { workspace: null });
    await openCreate(page);
    await expectShown(page, "Seleccionar...");
    await name(page).fill("ALTA");
    await expectBlocked(page);
  });

  test("la carga falla: no se guarda; al reintentar se coloca y conserva lo escrito", async ({ page }) => {
    await open(page, { mode: "fail" });
    await openCreate(page);
    await expect(dialog(page)).toContainText("No se pudieron cargar las sucursales.");
    await expectShown(page, "Sin sucursal elegida");
    await expect(branch(page)).toBeDisabled();
    await name(page).fill("ALTA");
    await expectBlocked(page);
    await setNet(page, { mode: "ok" });
    await dialog(page).getByRole("button", { name: "Reintentar" }).click();
    await expectShown(page, "S2 - Sucursal 2");
    await expect(dialog(page)).not.toContainText("La sucursal es requerida");
    await save(page);
    await expect.poll(() => writes(page)).toEqual(post({ sucursal: 2, ...NEW }));
  });

  test("la lista llega tarde: se coloca sin borrar lo escrito", async ({ page }) => {
    await open(page, { mode: "hold" });
    await openCreate(page);
    await expectShown(page, "Sin sucursal elegida");
    await name(page).fill("ALTA");
    await expectBlocked(page);
    await release(page);
    await expectShown(page, "S2 - Sucursal 2");
    await expect(name(page)).toHaveValue("ALTA");
    await save(page);
    await expect.poll(() => writes(page)).toEqual(post({ sucursal: 2, ...NEW }));
  });

  test("la del workspace llega cuando el usuario ya eligió otra: no la pisa", async ({ page }) => {
    await open(page, { branches: [1] });
    await openCreate(page);
    await name(page).fill("ALTA");
    await branch(page).selectOption("1");
    await setNet(page, { branches: [1, 2] });
    await refetch(page, "branches");
    await expect(branch(page).locator("option")).toHaveCount(3);
    await expectShown(page, "S1 - Sucursal 1");
    await save(page);
    await expect.poll(() => writes(page)).toEqual(post({ sucursal: 1, ...NEW }));
  });

  test("«Limpiar» vuelve a la del workspace, también si la lista llega después", async ({ page }) => {
    await open(page, { mode: "hold" });
    await openCreate(page);
    await name(page).fill("BORRADOR");
    await clear(page);
    await expect(name(page)).toHaveValue("");
    await release(page);
    await expectShown(page, "S2 - Sucursal 2");
    await branch(page).selectOption("1");
    await clear(page);
    await expectShown(page, "S2 - Sucursal 2");
  });
});

test.describe("rechazos del backend", () => {
  const DUPLICATED = "Los campos sucursal, codigo deben formar un conjunto único.";
  for (const mode of ["alta", "edición"] as const) {
    const start = async (page: Page) => {
      await open(page);
      await (mode === "alta" ? openCreate(page) : openEdit(page));
      await name(page).fill("NUEVO");
    };
    const fallback = mode === "alta" ? "Error al registrar el almacén" : "Error al actualizar el almacén";

    test(`${mode}: el motivo que no es de un campo sale en el aviso`, async ({ page }) => {
      await start(page);
      await setNet(page, { reject: { non_field_errors: [DUPLICATED] } });
      await save(page);
      await expect(page.getByText(DUPLICATED)).toBeVisible();
      await expect(page.getByText(fallback)).toHaveCount(0);
      await expect(name(page)).toHaveValue("NUEVO");
    });

    test(`${mode}: el error de un campo se queda bajo su campo`, async ({ page }) => {
      await start(page);
      await setNet(page, { reject: { codigo: ["Código no válido."] } });
      await save(page);
      await expect(dialog(page).getByText("Código no válido.")).toBeVisible();
      await expect(page.getByText(fallback)).toBeVisible();
      await code(page).fill("OTRO");
      await expect(dialog(page).getByText("Código no válido.")).toHaveCount(0);
    });
  }
});

test.describe("sin empresa de la sesión confirmada", () => {
  const status = (page: Page) => page.locator("#warehouse-branch-status");
  const retries = (page: Page) =>
    page.evaluate(() => (window as unknown as HarnessWindow).__companyRetries);

  for (const mode of ["alta", "edición"] as const) {
    const start = (page: Page) => (mode === "alta" ? openCreate(page) : openEdit(page));
    const shownWithout = mode === "alta" ? "Sin sucursal elegida" : "Sucursal #1";

    test(`${mode}: sin empresa asignada lo dice, sin «Reintentar»`, async ({ page }) => {
      await open(page, { company: "none" });
      await start(page);
      await expect(status(page)).toHaveText(
        "Tu usuario no tiene una empresa asignada. Pide a un administrador que te asigne una para continuar.",
      );
      await expect(status(page).getByRole("button")).toHaveCount(0);
      await expect(branch(page)).toBeDisabled();
      await expectShown(page, shownWithout);
      if (mode === "alta") {
        await name(page).fill("ALTA");
        await expectBlocked(page);
      } else {
        await saveNewName(page);
      }
    });

    test(`${mode}: cargando la empresa dice que carga`, async ({ page }) => {
      await open(page, { company: "loading" });
      await start(page);
      await expect(status(page)).toHaveText("Cargando sucursales...");
      await expect(branch(page)).toBeDisabled();
    });

    for (const [company, message] of [
      ["unknown", "No se pudo confirmar la empresa de tu usuario."],
      ["session-error", "No se pudo cargar tu sesión."],
    ] as const) {
      test(`${mode}: ${company} ofrece «Reintentar»; al confirmarse la empresa cargan las sucursales`, async ({
        page,
      }) => {
        await open(page, { company });
        await start(page);
        await expect(status(page)).toContainText(message);
        await expect(branch(page)).toBeDisabled();
        await expectShown(page, shownWithout);
        await name(page).fill("NUEVO");
        await status(page).getByRole("button", { name: "Reintentar" }).click();
        expect(await retries(page)).toBe(1);
        await expect(branch(page)).toBeEnabled();
        await expect(status(page)).toHaveCount(0);
        await expect(name(page)).toHaveValue("NUEVO");
        await expectShown(page, mode === "alta" ? "S2 - Sucursal 2" : "S1 - Sucursal 1");
        await save(page);
        await expect
          .poll(() => writes(page))
          .toEqual(mode === "alta" ? post({ sucursal: 2, codigo: "ALM-", nombre: "NUEVO" }) : patch({ nombre: "NUEVO" }));
      });
    }
  }
});
