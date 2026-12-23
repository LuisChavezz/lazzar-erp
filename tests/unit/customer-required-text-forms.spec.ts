import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1166 (issue #731): un obligatorio con solo espacios no manda nada y muestra
 * "Requerido" bajo su campo, en el alta y la edición de clientes y direcciones.
 * Monta los formularios REALES con sus hooks y servicios; solo se sustituyen el
 * cliente HTTP y la recuperación de sesión. Corre con `npm run test:unit`.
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
  direccion_fiscal: "AV. SIEMPRE VIVA",
  colonia: "CENTRO",
  codigo_postal: "44100",
  // Guardado con un espacio sobrante: no debe viajar si no se toca.
  ciudad: "GUADALAJARA ",
  estado: "JALISCO",
  numero_exterior: "10",
  numero_interior: null,
  delegacion: null,
  curp: null,
  activo: true,
  sat_regimen_fiscal: 1,
  sat_uso_cfdi: 3,
  dias_credito: 0,
  limite_credito: "0.00",
  facturama_verificado: null,
  facturama_faltantes: [],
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
  ciudad_envio: "GUADALAJARA",
  estado_envio: "JALISCO",
  referencias: "",
  is_default: false,
  activo: true,
  cliente: 41,
  empresa: 1,
};

const RESPONSES = {
  "/terceros/clientes/41/": CUSTOMER,
  "/terceros/clientes/verificar-rfc/": {
    rfc: CUSTOMER.rfc,
    valido: true,
    error: null,
    formato_verificado: false,
  },
  "/nucleo/sat/catalogos/": {
    regimenes_fiscales: [
      { id_sat_regimen_fiscal: 1, codigo: "601", descripcion: "General", aplica_fisica: false, aplica_moral: true },
    ],
    usos_cfdi: [
      { id_sat_uso_cfdi: 3, codigo: "G03", descripcion: "Gastos", aplica_fisica: true, aplica_moral: true },
    ],
    formas_pago: [],
    metodos_pago: [],
  },
};

const HARNESS = `
  var React = window.__modules[0];
  var Query = window.__modules[2];
  var h = React.createElement;
  var saved = function () { window.__saved = true; };
  var forms = {
    "cliente-alta": [window.__modules[4].default, { onSuccess: saved }],
    "cliente-edicion": [window.__modules[5].CustomerEditForm, { customerId: "41", showCreditFields: false, onSuccess: saved }],
    "direccion-alta": [window.__modules[6].default, { customerId: 41, customerRfc: window.__rfc, onSuccess: saved }],
    "direccion-edicion": [window.__modules[6].default, {
      customerId: 41, customerRfc: window.__rfc, addressToEdit: window.__address, onSuccess: saved
    }]
  };
  window.__writes = [];
  window.__http = function (method, url, data) {
    if (method !== "get") {
      window.__writes.push({ method: method, url: url, body: data });
      return Promise.resolve({ data: Object.assign({ id: 41 }, data) });
    }
    return url in window.__responses
      ? Promise.resolve({ data: window.__responses[url] })
      : Promise.reject(new Error("Petición inesperada: " + url));
  };
  var client = new Query.QueryClient({ defaultOptions: { queries: { retry: false } } });
  var session = { user: { id: "1", empresa: 1, role: "admin", permissions: [] }, expires: "2099-01-01T00:00:00.000Z" };
  window.__modules[1].createRoot(document.getElementById("root")).render(
    h(window.__modules[3].SessionProvider, { session: session, refetchOnWindowFocus: false },
      h(Query.QueryClientProvider, { client: client }, h(forms[window.__form][0], forms[window.__form][1])))
  );
`;

type FormKind = "cliente-alta" | "cliente-edicion" | "direccion-alta" | "direccion-edicion";

let script: string | undefined;

const input = (page: Page, field: string) => page.locator(`[name="${field}"]`);
const submit = (page: Page) => page.locator('button[type="submit"]').click();
/** El error que `FormInput` pinta bajo ese campo. */
const errorOf = (page: Page, field: string) => input(page, field).locator("xpath=../following-sibling::p");

const writes = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __writes: { method: string; url: string; body: Record<string, unknown> }[] }).__writes,
  );

const openForm = async (page: Page, form: FormKind) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@/src/features/customers/components/CustomerForm",
      "@/src/features/customers/components/CustomerEditForm",
      "@/src/features/customers/components/CustomerAddressForm",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__form = ${JSON.stringify(form)};
     window.__rfc = ${JSON.stringify(CUSTOMER.rfc)};
     window.__address = ${JSON.stringify(ADDRESS)};
     window.__responses = ${JSON.stringify(RESPONSES)};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/form`);
  expect(loadErrors).toEqual([]);
  await expect(page.locator('button[type="submit"]')).toBeVisible({ timeout: 20_000 });
};

const fillAll = async (page: Page, values: Record<string, string>) => {
  for (const [field, value] of Object.entries(values)) await input(page, field).fill(value);
};

const CUSTOMER_TEXT = {
  razon_social: "EMPRESA DE PRUEBA",
  nombre: "CONTACTO",
  direccion_fiscal: "AV. SIEMPRE VIVA",
  colonia: "CENTRO",
  codigo_postal: "44100",
  ciudad: "GUADALAJARA",
  estado: "JALISCO",
};

const ADDRESS_TEXT = {
  destinatario: "QUIEN RECIBE",
  empresa_envio: "PAQUETERIA",
  telefono_envio: "3312345678",
  celular_envio: "3398765432",
  direccion_envio: "CALLE 1",
  colonia_envio: "CENTRO",
  codigo_postal: "44100",
  ciudad_envio: "GUADALAJARA",
  estado_envio: "JALISCO",
};

const blank = <T extends object>(values: T) =>
  Object.fromEntries(Object.keys(values).map((field) => [field, " "]));

const expectBlocked = async (page: Page, fields: string[]) => {
  await submit(page);
  for (const field of fields) await expect(errorOf(page, field)).toHaveText("Requerido");
  // El envío ya terminó (el formulario se soltó) y no salió ninguna petición.
  await expect(page.locator('button[type="submit"]')).toBeEnabled();
  expect(await writes(page)).toEqual([]);
};

const fillNewCustomer = async (page: Page) => {
  await fillAll(page, { ...CUSTOMER_TEXT, rfc: CUSTOMER.rfc });
  await page.getByRole("button", { name: "Verificar RFC" }).click();
  await expect(page.getByRole("button", { name: "Cambiar RFC" })).toBeVisible();
  await input(page, "sat_regimen_fiscal").selectOption("1");
  await input(page, "sat_uso_cfdi").selectOption("3");
};

test.describe("Cliente", () => {
  test("alta: obligatorios con solo espacios no se envían; al corregirlos viajan recortados", async ({ page }) => {
    await openForm(page, "cliente-alta");
    await fillNewCustomer(page);
    await fillAll(page, blank(CUSTOMER_TEXT));
    await expectBlocked(page, Object.keys(CUSTOMER_TEXT));

    await fillAll(page, { ...CUSTOMER_TEXT, colonia: "  CENTRO ", ciudad: " GUADALAJARA" });
    await submit(page);
    await expect.poll(async () => (await writes(page)).length).toBe(1);
    const [{ method, url, body }] = await writes(page);
    expect([method, url]).toEqual(["post", "/terceros/clientes/"]);
    expect(body).toMatchObject({ ...CUSTOMER_TEXT, rfc: CUSTOMER.rfc, empresa: 1 });
  });

  test("alta: un solo campo con un espacio detiene el guardado", async ({ page }) => {
    await openForm(page, "cliente-alta");
    await fillNewCustomer(page);
    await input(page, "colonia").fill(" ");
    await input(page, "colonia").blur();
    await expect(errorOf(page, "colonia")).toHaveText("Requerido");
    await expectBlocked(page, ["colonia"]);
  });

  test("edición: cambiar un valor por un espacio no se envía", async ({ page }) => {
    await openForm(page, "cliente-edicion");
    await fillAll(page, blank(CUSTOMER_TEXT));
    await expectBlocked(page, Object.keys(CUSTOMER_TEXT));
  });

  test("edición: el PATCH lleva solo el campo tocado, recortado", async ({ page }) => {
    await openForm(page, "cliente-edicion");
    await input(page, "colonia").fill(" AMERICANA ");
    await submit(page);
    await expect.poll(() => writes(page)).toEqual([
      { method: "patch", url: "/terceros/clientes/41/", body: { colonia: "AMERICANA" } },
    ]);
  });
});

test.describe("Dirección de envío", () => {
  test("direccion-alta: obligatorios con solo espacios no se envían; al corregirlos viajan recortados", async ({ page }) => {
    await openForm(page, "direccion-alta");
    await fillAll(page, blank(ADDRESS_TEXT));
    await expectBlocked(page, Object.keys(ADDRESS_TEXT));

    await fillAll(page, { ...ADDRESS_TEXT, colonia_envio: "  CENTRO ", telefono_envio: " 3312345678 " });
    await submit(page);
    await expect.poll(async () => (await writes(page)).length).toBe(1);
    const [{ method, url, body }] = await writes(page);
    expect([method, url]).toEqual(["post", "/terceros/direcciones-clientes/"]);
    expect(body).toMatchObject({ ...ADDRESS_TEXT, cliente: 41 });
  });

  test("direccion-edicion: obligatorios con solo espacios no se envían; el PATCH lleva solo lo que cambió (EC-1168)", async ({ page }) => {
    await openForm(page, "direccion-edicion");
    await fillAll(page, blank(ADDRESS_TEXT));
    await expectBlocked(page, Object.keys(ADDRESS_TEXT));

    await fillAll(page, { ...ADDRESS_TEXT, colonia_envio: "  AMERICANA ", telefono_envio: " 3312345678 " });
    await submit(page);
    await expect.poll(() => writes(page)).toEqual([
      { method: "patch", url: "/terceros/direcciones-clientes/9/", body: { colonia_envio: "AMERICANA" } },
    ]);
  });
});

/** El CP se valida fuera del esquema: debe usar el valor ya recortado. */
test.describe("Código postal con espacios sobrantes", () => {
  // `maxLength` corta lo tecleado a 5; un valor puesto por código no pasa por él.
  const setPadded = (page: Page) =>
    input(page, "codigo_postal").evaluate((element) => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setValue.call(element, " 44200 ");
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });

  for (const form of ["cliente-edicion", "direccion-edicion"] as const) {
    test(`${form}: no da error al salir del campo y se guarda recortado`, async ({ page }) => {
      await openForm(page, form);
      await input(page, "codigo_postal").focus();
      await setPadded(page);
      await expect(input(page, "codigo_postal")).toHaveValue(" 44200 ");
      await input(page, "codigo_postal").blur();
      await expect(errorOf(page, "codigo_postal")).toHaveCount(0);
      await submit(page);
      await expect.poll(async () => (await writes(page)).map(({ body }) => body.codigo_postal)).toEqual(["44200"]);
    });
  }
});
