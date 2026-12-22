import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1165: monta en Chromium las listas REALES de ubicaciones, productos y
 * variantes (tabla, diálogo, formulario y hooks) con la red sustituida. Ningún
 * cambio de un catálogo borra lo escrito en una edición abierta.
 */

// Un solo worker: cada uno empaquetaría las tres listas por su cuenta.
test.describe.configure({ mode: "default" });

type Row = Record<string, unknown>;
interface HarnessWindow {
  __net: Record<string, Row[]>;
  __hold: string[];
  __held: (() => void)[];
  __writes: { method: string; url: string; body: Row }[];
  /** Cuerpo de un 400 para la siguiente escritura. */
  __reject: Row | null;
  __client: { invalidateQueries: (filters: { queryKey: string[] }) => Promise<void> };
}

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "next/navigation": `
    var params = new URLSearchParams();
    exports.usePathname = function () { return "/config"; };
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
    exports.useSearchParams = function () { return params; };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle", retry: function () {} }; };
  `,
  "@/src/api/v1.api": `
    var axios = require("axios");
    var notFound = function () {
      return Promise.reject(new axios.AxiosError("404", "ERR_BAD_REQUEST", {}, {}, { status: 404, data: {} }));
    };
    // Como el backend: aplica lo enviado a la fila del listado y la devuelve.
    var write = function (method) {
      return function (url, body) {
        window.__writes.push({ method: method, url: url, body: body });
        if (window.__reject) {
          return Promise.reject(new axios.AxiosError("400", "ERR_BAD_REQUEST", {}, {}, { status: 400, data: window.__reject }));
        }
        var parts = url.split("/").filter(Boolean);
        var id = Number(parts.pop());
        var list = "/" + parts.join("/") + "/";
        window.__net[list] = window.__net[list].map(function (row) {
          return (row.id_ubicacion || row.id) === id ? Object.assign({}, row, body) : row;
        });
        return Promise.resolve({ data: window.__net[list].find(function (row) { return (row.id_ubicacion || row.id) === id; }) });
      };
    };
    exports.v1_api = {
      get: function (url, config) {
        var paged = config && config.params && config.params.limit !== undefined || url.indexOf("/selector/") > 0;
        var answer = function () {
          var rows = window.__net[url];
          if (!rows) return notFound();
          return Promise.resolve({ data: paged ? { count: rows.length, next: null, previous: null, results: rows } : rows });
        };
        if (window.__hold.indexOf(url) < 0) return answer();
        return new Promise(function (resolve, reject) {
          window.__held.push(function () { answer().then(resolve, reject); });
        });
      },
      put: write("PUT"),
      patch: write("PATCH"),
    };
  `,
};

const URLS = {
  warehouses: "/inventarios/almacenes/",
  categories: "/catalogo/categoria-producto/",
  units: "/nucleo/unidades-medida/",
  taxes: "/nucleo/impuestos/",
  colors: "/catalogo/color/",
};

const almacen = (id: number, nombre = `Almacen ${id}`) => ({
  id_almacen: id, empresa: 1, sucursal: 1, codigo: `ALM-${id}`, nombre, estatus: "ACTIVO",
});
const named = (id: number, nombre = `Nombre ${id}`) => ({ id, nombre, clave: `C${id}`, linea: "BLUSAS", activo: true });

const location = (id: number) => ({
  id_ubicacion: id, empresa: 1, sucursal: 1, almacen: 1, almacen_nombre: "Almacen 1", tipo_ubicacion: "INVENTARIO",
  estatus: "ACTIVO", pasillo: `PASILLO ${id}`, rack: `R${id}`, nivel: "", posicion: "", nombre_completo: `UBI-${id}`,
});
/** La clave SAT del producto 1 (77) está activa; la del 2 (78) responde 404. */
const product = (id: number) => ({
  id, empresa: 1, categoria_producto: 1, categoria_producto_nombre: "Nombre 1", categoria_producto_linea: "BLUSAS",
  unidad_medida: 1, impuesto: 1, sat_prodserv: 76 + id, sat_unidad: null, nombre: `PRODUCTO ${id}`, descripcion: "D",
  tipo: 3, precio_base: "10.00", cod_proscai: "", codigo: `COD-${id}`, activo: true,
});
const variant = (id: number) => ({
  id, empresa: 1, nombre: `V${id}`, producto: 1, color: 1, talla: null, sku: `SKU-${id}`, cod_proscai: "",
  producto_nombre: "PRODUCTO 1", color_nombre: "Nombre 1", precio_base: "10.00", activo: true,
});

const NET: Record<string, Row | Row[]> = {
  "/nucleo/sat/prod-serv/77/": { id_sat_prodserv: 77, codigo: "53101500", descripcion: "Pantalones" },
  [URLS.warehouses]: [almacen(1), almacen(2)],
  [URLS.categories]: [named(1), named(2)],
  [URLS.units]: [named(1), named(2)],
  [URLS.taxes]: [named(1), named(2)],
  [URLS.colors]: [named(1), named(2)],
  "/catalogo/tipo-producto/": [{ id: 3, codigo: "PT", nombre: "Producto terminado", activo: true }],
  "/catalogo/talla/": [],
  "/nucleo/mis-sucursales/": [],
  "/inventarios/ubicaciones/": [location(1), location(2)],
  "/catalogo/producto/": [product(1), product(2)],
  "/catalogo/producto/selector/": [
    { id: 1, nombre: "PRODUCTO 1", codigo: null, cod_proscai: "", tipo: 6, tipo_codigo: "COMPRAS", categoria_producto: 1 },
    { id: 7, nombre: "CON TALLA", codigo: null, cod_proscai: "", tipo: 3, tipo_codigo: "PT", categoria_producto: 1 },
  ],
  "/catalogo/producto-variante/": [variant(1), variant(2)],
};

const FORMS = {
  ubicacion: { list: "/inventarios/ubicaciones/", other: "rack", otherValue: "R9", module: 6, text: "pasillo", saved: (id: number) => `PASILLO ${id}`, select: "almacen", key: "warehouses", url: URLS.warehouses, item: almacen },
  producto: { list: "/catalogo/producto/", other: "precio_base", otherValue: "25.50", module: 7, text: "nombre", saved: (id: number) => `PRODUCTO ${id}`, select: "categoria_producto", key: "product-categories", url: URLS.categories, item: named },
  variante: { list: "/catalogo/producto-variante/", other: "precio_base", otherValue: "25.50", module: 8, text: "sku", saved: (id: number) => `SKU-${id}`, select: "color", key: "colors", url: URLS.colors, item: named },
};
type Form = (typeof FORMS)[keyof typeof FORMS];

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (page: Page, form: Form, hold: string[] = []) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/locations/components/LocationList",
      "@/src/features/products/components/ProductList",
      "@/src/features/product-variants/components/ProductVariantList",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const harness = `
    var React = window.__modules[0], Query = window.__modules[2], h = React.createElement;
    window.__writes = []; window.__held = []; window.__reject = null;
    window.__hold = ${JSON.stringify(hold)};
    window.__net = ${JSON.stringify(NET)};
    window.__client = new Query.QueryClient({
      defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
    });
    var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", empresa: 1, permissions: [] } };
    window.__modules[1].createRoot(document.getElementById("root")).render(
      h(window.__modules[5].Theme, null,
        h(window.__modules[3].SessionProvider, { session: session, refetchOnWindowFocus: false },
          h(Query.QueryClientProvider, { client: window.__client },
            h(window.__modules[${form.module}].default), h(window.__modules[4].Toaster)))));
  `;
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    script,
  )}${inline(harness)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/config`);
};

const text = (page: Page, form: Form) => page.locator(`form input[name=${form.text}]`);
const select = (page: Page, name: string) => page.locator(`form select[name=${name}]`);
const clear = (page: Page) => page.getByRole("button", { name: "Limpiar", exact: true }).click();

const openEdit = async (page: Page, form: Form, id: number, value = form.saved(id)) => {
  const row = page.locator("tbody tr").nth(id - 1);
  await row.getByRole("button").last().click();
  await page.getByRole("menuitem", { name: "Editar", exact: true }).click();
  await expect(text(page, form)).toHaveValue(value);
};

const refetchWith = (page: Page, form: Form, rows: Row[]) =>
  page.evaluate(
    ([url, key, next]) => {
      const w = window as unknown as HarnessWindow;
      w.__net[url as string] = next as Row[];
      return w.__client.invalidateQueries({ queryKey: [key as string] });
    },
    [form.url, form.key, rows] as const,
  );

const writes = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__writes);

const submit = (page: Page) => page.locator("form button[type=submit]").click();
const setHarness = (page: Page, patch: Partial<HarnessWindow>) =>
  page.evaluate((next) => void Object.assign(window, next), patch as Record<string, unknown>);

const release = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as HarnessWindow;
    w.__hold = [];
    w.__held.splice(0).forEach((go) => go());
  });

for (const [name, form] of Object.entries(FORMS)) {
  test.describe(name, () => {
    test("un refetch con datos distintos conserva lo escrito y lo elegido", async ({ page }) => {
      await open(page, form);
      await openEdit(page, form, 1);
      await text(page, form).fill("BORRADOR");
      await select(page, form.select).selectOption("2");
      await refetchWith(page, form, [form.item(1), form.item(2, "Renombrado"), form.item(3)]);
      await expect(select(page, form.select)).toContainText("Renombrado");
      await expect(text(page, form)).toHaveValue("BORRADOR");
      await expect(select(page, form.select)).toHaveValue("2");
    });

    test("si el catálogo pierde el valor guardado, se vacía solo ese campo, y vuelve con él", async ({ page }) => {
      await open(page, form);
      await openEdit(page, form, 1);
      await text(page, form).fill("BORRADOR");
      await refetchWith(page, form, [form.item(2)]);
      await expect(select(page, form.select)).toHaveValue("0");
      await expect(text(page, form)).toHaveValue("BORRADOR");
      await clear(page);
      await expect(text(page, form)).toHaveValue(form.saved(1));
      await expect(select(page, form.select)).toHaveValue("0");
      await refetchWith(page, form, [form.item(1), form.item(2)]);
      await expect(select(page, form.select)).toHaveValue("1");
    });

    test("«Limpiar» devuelve lo guardado, y otro registro abre con lo suyo", async ({ page }) => {
      await open(page, form);
      await openEdit(page, form, 1);
      await text(page, form).fill("BORRADOR");
      await select(page, form.select).selectOption("2");
      await clear(page);
      await expect(text(page, form)).toHaveValue(form.saved(1));
      await expect(select(page, form.select)).toHaveValue("1");
      await text(page, form).fill("BORRADOR");
      await page.getByRole("button", { name: "Cerrar", exact: true }).click();
      await openEdit(page, form, 2);
      await expect(select(page, form.select)).toHaveValue("1");
    });
  });
}

for (const [name, form] of Object.entries(FORMS)) {
  test.describe(`guardar ${name}`, () => {
    test("envía solo el campo que cambió, y sin cambios no envía nada", async ({ page }) => {
      await open(page, form);
      await openEdit(page, form, 1);
      await submit(page);
      await expect(page.getByText("No hay cambios que guardar.")).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(await writes(page)).toEqual([]);
      await openEdit(page, form, 1);
      await text(page, form).fill("NUEVO");
      await submit(page);
      await expect
        .poll(() => writes(page))
        .toEqual([{ method: "PATCH", url: `${form.list}1/`, body: { [form.text]: "NUEVO" } }]);
    });

    test("al reabrir con la lista sin responder muestra lo guardado, y otro cambio no lo deshace", async ({ page }) => {
      await open(page, form);
      await openEdit(page, form, 1);
      await text(page, form).fill("NUEVO");
      await setHarness(page, { __hold: [form.list] });
      await submit(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await openEdit(page, form, 1, "NUEVO");
      await page.locator(`form input[name=${form.other}]`).fill(form.otherValue);
      await submit(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const sent = await writes(page);
      expect(Object.keys(sent[1].body)).toEqual([form.other]);
      const row = await page.evaluate((url) => (window as unknown as HarnessWindow).__net[url] as Row[], form.list);
      expect(row[0][form.text]).toBe("NUEVO");
      expect(String(row[0][form.other])).toContain(form.otherValue.replace(/0$/, ""));
    });
  });
}

for (const [field, key, url, message] of [
  ["unidad_medida", "units-of-measure", URLS.units, "La unidad elegida ya no está disponible. Elige otra."],
  ["impuesto", "taxes", URLS.taxes, "El impuesto elegido ya no está disponible. Elige otro."],
] as const) {
  const form = { ...FORMS.producto, key, url };
  const withoutValue = (page: Page) =>
    page.evaluate(
      ([list, name]) => {
        const net = (window as unknown as HarnessWindow).__net;
        net[list] = (net[list] as Row[]).map((row) => ({ ...row, [name]: null }));
        return (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["products"] });
      },
      [form.list, field] as const,
    );

  test(`producto sin ${field}: lo elegido que sale del catálogo no se guarda vacío`, async ({ page }) => {
    await open(page, form);
    await withoutValue(page);
    await openEdit(page, form, 1);
    await select(page, field).selectOption("2");
    await text(page, form).fill("NUEVO");
    await refetchWith(page, form, [named(1), named(3)]);
    await expect(select(page, field)).toHaveValue("0");
    await submit(page);
    await expect(page.getByText(message)).toBeVisible();
    await select(page, field).focus();
    await text(page, form).focus();
    await expect(page.getByText(message)).toBeVisible();
    expect(await writes(page)).toEqual([]);
    await select(page, field).selectOption("3");
    await submit(page);
    await expect.poll(async () => (await writes(page)).map((w) => w.body)).toEqual([{ nombre: "NUEVO", [field]: 3 }]);
  });

  test(`producto sin ${field}: se guarda sin él, también tras «Limpiar»`, async ({ page }) => {
    await open(page, form);
    await withoutValue(page);
    await openEdit(page, form, 1);
    await select(page, field).selectOption("2");
    await refetchWith(page, form, [named(1)]);
    await expect(select(page, field)).toHaveValue("0");
    await clear(page);
    await text(page, form).fill("NUEVO");
    await submit(page);
    await expect.poll(async () => (await writes(page)).map((w) => w.body)).toEqual([{ nombre: "NUEVO" }]);
  });
}

test("variante: cambiar a un producto sin talla la envía como null, y solo eso", async ({ page }) => {
  const form = FORMS.variante;
  await open(page, form);
  await page.evaluate((url) => {
    const w = window as unknown as HarnessWindow;
    w.__net[url] = (w.__net[url] as Row[]).map((row) => ({ ...row, producto: 7, producto_nombre: "CON TALLA", talla: 5 }));
    w.__net["/catalogo/talla/"] = [{ id: 5, nombre: "M" }];
    return w.__client.invalidateQueries({ queryKey: ["product-variants"] });
  }, form.list);
  await openEdit(page, form, 1);
  await expect(select(page, "talla")).toHaveValue("5");
  await page.locator("form").getByRole("button", { name: /^Producto/ }).click();
  const picker = page.getByRole("dialog").last();
  await picker.getByText("PRODUCTO 1").first().click();
  await picker.getByRole("button", { name: /Confirmar/ }).click();
  await expect(select(page, "talla")).toHaveCount(0);
  await submit(page);
  await expect.poll(async () => (await writes(page)).map((w) => w.body)).toEqual([{ producto: 1, talla: null }]);
});

test("ubicación: un 400 pinta su campo, y las coordenadas repetidas van bajo el pasillo", async ({ page }) => {
  const form = FORMS.ubicacion;
  const dialog = page.getByRole("dialog");
  await open(page, form);
  await openEdit(page, form, 1);
  await text(page, form).fill("NUEVO");
  await setHarness(page, { __reject: { rack: ["Rack inválido."] } });
  await submit(page);
  await expect(page.locator("form div", { has: page.locator("input[name=rack]") }).last().locator("..")).toContainText("Rack inválido.");
  await setHarness(page, { __reject: { non_field_errors: ["Coordenadas repetidas."] } });
  await submit(page);
  await expect(dialog.getByText("Coordenadas repetidas.")).toBeVisible();
  await expect(text(page, form)).toHaveValue("NUEVO");
});

test("ubicación: cargando, error y sin almacenes activos se distinguen", async ({ page }) => {
  const form = FORMS.ubicacion;
  const dialog = page.getByRole("dialog");
  const missing = dialog.getByText("Almacenes activos");
  const openNew = () => page.getByRole("button", { name: "+ Nueva Ubicación" }).click();

  await open(page, form, [URLS.warehouses]);
  await openNew();
  await expect(dialog.getByRole("status", { name: "Cargando formulario de ubicación" })).toHaveCount(1);
  await expect(missing).toHaveCount(0);

  // La petición retenida falla: sin filas para esa URL la red responde 404.
  await page.evaluate((url) => {
    delete (window as unknown as HarnessWindow).__net[url];
  }, URLS.warehouses);
  await release(page);
  await expect(dialog).toContainText("Error al cargar los almacenes");
  await expect(missing).toHaveCount(0);

  await refetchWith(page, form, [{ ...almacen(1), estatus: "INACTIVO" }]);
  await expect(missing).toBeVisible();
  await expect(dialog).not.toContainText("Error al cargar los almacenes");

  await refetchWith(page, form, [almacen(1)]);
  await expect(text(page, form)).toBeVisible();
});

test("producto: lo escrito antes de que carguen los catálogos se conserva", async ({ page }) => {
  const form = FORMS.producto;
  await open(page, form, [URLS.categories, URLS.units, URLS.taxes]);
  await openEdit(page, form, 1);
  await text(page, form).fill("BORRADOR");
  await release(page);
  for (const field of ["categoria_producto", "unidad_medida", "impuesto"]) {
    await expect(select(page, field)).toHaveValue("1");
  }
  await expect(text(page, form)).toHaveValue("BORRADOR");
});

test("producto: guardar antes de que carguen los catálogos no toca los demás campos", async ({ page }) => {
  const form = FORMS.producto;
  await open(page, form, [URLS.categories, URLS.units, URLS.taxes]);
  await openEdit(page, form, 1);
  await text(page, form).fill("BORRADOR");
  await page.locator("form button[type=submit]").click();
  await expect.poll(() => writes(page)).toEqual([
    {
      method: "PATCH",
      url: "/catalogo/producto/1/",
      body: { nombre: "BORRADOR" },
    },
  ]);
});

test("producto: una clave SAT dada de baja se vacía solo en su campo", async ({ page }) => {
  const form = FORMS.producto;
  const satUrl = "/nucleo/sat/prod-serv/78/";
  await open(page, form, [satUrl]);
  await openEdit(page, form, 2);
  await text(page, form).fill("BORRADOR");
  await release(page);
  const satKey = page.getByRole("button", { name: /^SAT Prod\/Serv/ });
  await expect(satKey).toHaveText("Seleccionar...");
  await expect(page.getByRole("dialog")).toContainText("La clave guardada ya no está activa; elige otra.");
  await expect(text(page, form)).toHaveValue("BORRADOR");
  await clear(page);
  await expect(text(page, form)).toHaveValue(form.saved(2));
  await expect(satKey).toHaveText("Seleccionar...");
  await page.locator("form button[type=submit]").click();
  // La clave era obligatoria (el producto la tenía): sin elegir otra no se guarda.
  await expect(page.getByRole("dialog")).toContainText("La clave SAT prod/serv es requerida");
  expect(await writes(page)).toEqual([]);
});
