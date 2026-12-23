import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1168 (issue #736): editar una dirección envía solo lo que cambió, y
 * "Editar" espera a que la lista se relea en CADA apertura del diálogo. Monta
 * `CustomerList` REAL (lista, diálogos y formulario); solo se sustituyen el
 * cliente HTTP, la navegación de Next y el export a PDF. Las lecturas de direcciones quedan en
 * espera hasta que la prueba las responde. Corre con `npm run test:unit`.
 */

const ORIGIN = "http://harness.test";

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "next/navigation": `
    var router = { push: function () {}, replace: function () {}, prefetch: function () {} };
    exports.useRouter = function () { return router; };
    exports.usePathname = function () { return location.pathname; };
    exports.useSearchParams = function () { return new URLSearchParams(location.search); };
  `,
  "@/src/api/v1.api": `
    var call = function (method) {
      return function (url, data) { return window.__http(method, url, data); };
    };
    exports.v1_api = {
      get: call("get"), post: call("post"), patch: call("patch"), postForm: call("postForm")
    };
  `,
  "@/src/features/customers/hooks/useCustomerPdfExport": `exports.useCustomerPdfExport = function () {};`,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle", retry: function () {} }; };
  `,
};

const CUSTOMER = {
  id: 41,
  empresa: 1,
  razon_social: "EMPRESA DE PRUEBA",
  nombre: "CONTACTO",
  telefono: "3312345678",
  correo: "pagos@prueba.test",
  rfc: "EKU9003173C9",
  codigo_postal: "44100",
  activo: true,
  fecha_ultima_compra: null,
};

const ADDRESS = {
  id: 9,
  destinatario: "QUIEN RECIBE",
  empresa_envio: "PAQUETERIA",
  telefono_envio: "3312345678",
  celular_envio: "3398765432",
  direccion_envio: "CALLE 1",
  colonia_envio: "CENTRO",
  codigo_postal: "44100",
  // Guardada con un espacio sobrante y sin referencias: no viajan si no se tocan.
  ciudad_envio: "GUADALAJARA ",
  estado_envio: "JALISCO",
  referencias: null as string | null,
  is_default: true,
  activo: true,
  cliente: 41,
  empresa: 1,
};

const HARNESS = `
  var h = window.__modules[0].createElement;
  var Query = window.__modules[2];
  window.__writes = [];
  window.__reads = [];
  window.__http = function (method, url, data) {
    if (method !== "get") {
      window.__writes.push({ method: method, url: url, body: data });
      return Promise.resolve({ data: Object.assign({}, window.__address, data) });
    }
    if (url === "/terceros/direcciones-clientes/") {
      return new Promise(function (resolve, reject) {
        window.__reads.push({
          ok: function (rows) { resolve({ data: rows }); },
          fail: function () { reject(new Error("sin red")); }
        });
      });
    }
    if (url === "/terceros/clientes/") {
      return Promise.resolve({ data: { count: 1, next: null, previous: null, results: [window.__customer] } });
    }
    return url === "/terceros/clientes/41/"
      ? Promise.resolve({ data: window.__customer })
      : Promise.reject(new Error("Petición inesperada: " + url));
  };
  // staleTime de la app: sin la relectura forzada, reabrir no pediría nada.
  var client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  var session = {
    expires: "2099-01-01T00:00:00.000Z",
    user: { id: "1", empresa: 1, role: "user", permissions: window.__permissions,
      is_admin_empresa: false, is_superuser: false }
  };
  window.__modules[1].createRoot(document.getElementById("root")).render(
    h(window.__modules[4].Theme, null,
      h(window.__modules[3].SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: client },
          h(window.__modules[5].CustomerList), h(window.__modules[6].Toaster)))));
`;

let script: string | undefined;

interface HarnessWindow {
  __writes: { method: string; url: string; body: Record<string, unknown> }[];
  __reads: { ok: (rows: unknown[]) => void; fail: () => void }[];
}

const writes = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__writes);
const readCount = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__reads.length);

/** Responde la lectura número `index` (desde 0); sin filas, la hace fallar. */
const answerRead = async (page: Page, index: number, rows?: unknown[]) => {
  await expect.poll(() => readCount(page)).toBe(index + 1);
  await page.evaluate(
    ([at, data]) => {
      const read = (window as unknown as HarnessWindow).__reads[at as number];
      if (data) read.ok(data as unknown[]);
      else read.fail();
    },
    [index, rows ?? null] as const,
  );
};

const editButton = (page: Page) => page.getByRole("button", { name: /^Editar direccion/ });
const input = (page: Page, field: string) => page.locator(`[name="${field}"]`);
const submit = (page: Page) => page.getByRole("button", { name: "Actualizar Dirección" }).click();

const openAddresses = async (page: Page) => {
  await page.getByRole("button", { name: /EMPRESA DE PRUEBA/ }).first().click();
  await page.getByRole("menuitem", { name: "Direcciones", exact: true }).click();
};

const closeDialog = async (page: Page) => {
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

const expectEditBlocked = async (page: Page, reason: RegExp) => {
  await expect(editButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(editButton(page)).toHaveAttribute("title", reason);
  // `force`: Playwright no pulsa un `aria-disabled` por su cuenta; el usuario sí puede.
  await editButton(page).click({ force: true });
  await expect(input(page, "colonia_envio")).toHaveCount(0);
};

const expectEditEnabled = (page: Page) => expect(editButton(page)).not.toHaveAttribute("aria-disabled");

const start = async (page: Page, permissions = ["R-CRM-CLIENTES", "E-CRM-CLIENTES"]) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@radix-ui/themes",
      "@/src/features/customers/components/CustomerList",
      "react-hot-toast",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__customer = ${JSON.stringify(CUSTOMER)};
     window.__address = ${JSON.stringify(ADDRESS)};
     window.__permissions = ${JSON.stringify(permissions)};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/sales/customers`);
  expect(loadErrors).toEqual([]);
  await openAddresses(page);
};

const startEditing = async (page: Page) => {
  await start(page);
  await answerRead(page, 0, [ADDRESS]);
  await expectEditEnabled(page);
  await editButton(page).click();
  await expect(input(page, "colonia_envio")).toHaveValue("CENTRO");
};

test.describe("Qué se envía", () => {
  test("editar un campo envía solo ese campo", async ({ page }) => {
    await startEditing(page);
    await input(page, "colonia_envio").fill(" AMERICANA ");
    await submit(page);
    await expect.poll(() => writes(page)).toEqual([
      { method: "patch", url: "/terceros/direcciones-clientes/9/", body: { colonia_envio: "AMERICANA" } },
    ]);
  });

  test("is_default viaja si se cambió", async ({ page }) => {
    await startEditing(page);
    await input(page, "is_default").click({ force: true });
    await submit(page);
    await expect.poll(async () => (await writes(page)).map(({ body }) => body)).toEqual([{ is_default: false }]);
  });

  test("sin cambios no se envía nada, se avisa y el formulario se cierra", async ({ page }) => {
    await startEditing(page);
    await submit(page);
    await expect(page.getByText("No hay cambios que guardar.")).toBeVisible();
    await expect(input(page, "colonia_envio")).toHaveCount(0);
    // Mismo camino que un guardado: vuelve a la lista, que se relee.
    await answerRead(page, 1, [ADDRESS]);
    await expectEditEnabled(page);
    expect(await writes(page)).toEqual([]);
  });

  test("un CP heredado inválido sigue deteniendo el guardado de otro campo", async ({ page }) => {
    await start(page);
    await answerRead(page, 0, [{ ...ADDRESS, codigo_postal: "1234" }]);
    await editButton(page).click();
    await input(page, "colonia_envio").fill("AMERICANA");
    await submit(page);
    await expect(page.getByText("El código postal debe tener exactamente 5 dígitos.")).toBeVisible();
    expect(await writes(page)).toEqual([]);
  });
});

test.describe("«Editar» espera la lectura de esta apertura", () => {
  test("con datos en caché se deshabilita hasta que llega; lo demás sigue funcionando", async ({ page }) => {
    await start(page);
    await answerRead(page, 0, [ADDRESS]);
    await expectEditEnabled(page);
    await closeDialog(page);

    await openAddresses(page);
    await expect(page.getByText("QUIEN RECIBE")).toBeVisible();
    await expectEditBlocked(page, /podrás editar al terminar/);
    await page.getByRole("button", { name: "Expandir" }).click();
    await expect(page.getByRole("button", { name: "Colapsar" })).toBeVisible();
    await page.getByPlaceholder("Buscar dirección...").fill("nada");
    await expect(page.getByText(/Sin resultados/)).toBeVisible();
    await page.getByPlaceholder("Buscar dirección...").fill("");
    await expect(page.getByRole("button", { name: "Agregar", exact: true })).toBeEnabled();

    // La fila que se edita es la recién leída.
    await answerRead(page, 1, [{ ...ADDRESS, colonia_envio: "DE OTRA PERSONA" }]);
    await expectEditEnabled(page);
    await editButton(page).click();
    await expect(input(page, "colonia_envio")).toHaveValue("DE OTRA PERSONA");
  });

  test("si la relectura falla sigue deshabilitado, y se habilita al reintentar con éxito", async ({ page }) => {
    await start(page);
    await answerRead(page, 0, [ADDRESS]);
    await expectEditEnabled(page);
    await closeDialog(page);

    await openAddresses(page);
    await answerRead(page, 1);
    await expect(page.getByRole("alert")).toContainText("No se pudieron actualizar las direcciones");
    await expectEditBlocked(page, /No se pudieron actualizar/);

    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("button", { name: "Reintentando…" })).toBeDisabled();
    await expectEditBlocked(page, /podrás editar al terminar/);
    await answerRead(page, 2);
    await expectEditBlocked(page, /No se pudieron actualizar/);

    await page.getByRole("button", { name: "Reintentar" }).click();
    await answerRead(page, 3, [ADDRESS]);
    await expectEditEnabled(page);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("si nunca cargó, se puede reintentar desde el diálogo", async ({ page }) => {
    await start(page);
    await answerRead(page, 0);
    await expect(page.getByText("No se pudieron cargar las direcciones")).toBeVisible();
    await page.getByRole("button", { name: "Reintentar" }).click();
    await answerRead(page, 1, [ADDRESS]);
    await expectEditEnabled(page);
  });

  test("tras guardar, no se edita desde la fila anterior y se puede volver al valor previo", async ({ page }) => {
    await startEditing(page);
    await input(page, "colonia_envio").fill("AMERICANA");
    await submit(page);

    // La lista reabre con la fila anterior mientras se relee.
    await expect(page.getByText(/CALLE 1, CENTRO/)).toBeVisible();
    await expectEditBlocked(page, /podrás editar al terminar/);
    await answerRead(page, 1, [{ ...ADDRESS, colonia_envio: "AMERICANA" }]);
    await expectEditEnabled(page);

    await editButton(page).click();
    await input(page, "colonia_envio").fill("CENTRO");
    await submit(page);
    await expect.poll(async () => (await writes(page)).map(({ body }) => body)).toEqual([
      { colonia_envio: "AMERICANA" },
      { colonia_envio: "CENTRO" },
    ]);
  });

  test("una lectura de la apertura anterior no habilita «Editar»", async ({ page }) => {
    await start(page);
    await answerRead(page, 0, [ADDRESS]);
    await expectEditEnabled(page);
    await closeDialog(page);

    await openAddresses(page);
    await expect.poll(() => readCount(page)).toBe(2);
    await closeDialog(page);
    await openAddresses(page);
    await expect.poll(() => readCount(page)).toBe(3);
    // Llega la lectura de la apertura cerrada.
    await page.evaluate(
      (rows) => (window as unknown as HarnessWindow).__reads[1].ok(rows),
      [{ ...ADDRESS, colonia_envio: "VIEJA" }],
    );
    await expectEditBlocked(page, /podrás editar al terminar/);
    await expect(page.getByText(/VIEJA/)).toHaveCount(0);
    await answerRead(page, 2, [ADDRESS]);
    await expectEditEnabled(page);
  });

  test("sin permiso de edición la lista es de solo lectura", async ({ page }) => {
    await start(page, ["R-CRM-CLIENTES"]);
    await answerRead(page, 0, [ADDRESS]);
    await expect(page.getByText("QUIEN RECIBE")).toBeVisible();
    await expect(editButton(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Agregar", exact: true })).toHaveCount(0);
  });
});
