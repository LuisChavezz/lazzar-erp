import { expect, type Page } from "@playwright/test";
import { bundleForBrowser } from "./browserBundle";

/**
 * Arnés de los tres formularios que comparten `QuoteFormContent` (EC-1164): alta
 * y edición de cotización, y edición del pedido en Mesa de Control. Monta en
 * Chromium los componentes REALES con sus hooks y servicios. Solo se sustituyen
 * el cliente HTTP, la navegación de Next y los componentes diferidos: el alta
 * de cliente es un botón que entrega `NEW_CUSTOMER`.
 */

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "next/image": `exports.__esModule = true; exports.default = "img";`,
  "next/navigation": `
    var router = { push: function () {}, replace: function () {}, prefetch: function () {} };
    exports.useRouter = function () { return router; };
    exports.usePathname = function () { return location.pathname; };
    exports.useSearchParams = function () { return new URLSearchParams(location.search); };
  `,
  "next/dynamic": `
    var React = require("react");
    exports.__esModule = true;
    exports.default = function () {
      return function (props) {
        return props.onCreated
          ? React.createElement("button", {
              type: "button",
              onClick: function () { props.onCreated(window.__newCustomer); }
            }, "Guardar cliente nuevo")
          : null;
      };
    };
  `,
  "@/src/api/v1.api": `
    exports.v1_api = {
      get: function (url, config) { return window.__http("get", url, (config && config.params) || {}); },
      post: function (url, data) { return window.__http("post", url, data); }
    };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle", retry: function () {} }; };
  `,
};

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Theme = window.__modules[4].Theme;
  var forms = {
    create: [window.__modules[5].default, {}],
    edit: [window.__modules[6].QuoteEditForm, { quoteId: 7 }],
    mesa: [window.__modules[7].PedidoMesaControlEditForm, { pedidoId: 7 }]
  };
  var h = React.createElement;
  window.__writes = [];
  window.__http = function (method, url, data) {
    if (method === "post") {
      window.__writes.push({ url: url, body: data });
      return Promise.resolve({ data: {} });
    }
    var key = url.split("?")[0];
    // ?cliente=: cada cliente trae solo sus direcciones, como el backend.
    if (key === "/terceros/direcciones-clientes/") {
      return Promise.resolve({
        data: window.__responses[key].filter(function (row) { return row.cliente === data.cliente; })
      });
    }
    return key in window.__responses
      ? Promise.resolve({ data: window.__responses[key] })
      : Promise.reject(new Error("Petición inesperada: " + url));
  };
  var client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  var session = {
    expires: "2099-01-01T00:00:00.000Z",
    user: { id: "4", name: "Ana Ruiz", empresa: 1, role: "admin", permissions: [] }
  };
  var form = forms[window.__form];
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: client }, h(form[0], form[1])))));
`;

export type FormKind = "create" | "edit" | "mesa";

/** Los siete campos que la casilla sobrescribe. */
export interface Shipping {
  destinatario: string;
  empresaEnvio: string;
  direccionEnvio: string;
  coloniaEnvio: string;
  codigoPostalEnvio: string;
  ciudadEnvio: string;
  estadoEnvio: string;
}

const customer = (id: number, name: string, fiscal: Record<string, string>) => ({
  id,
  razon_social: `${name} SA`,
  nombre: `CONTACTO ${name}`,
  rfc: "AAA010101AAA",
  correo: `${name.toLowerCase()}@example.com`,
  telefono: "3311112222",
  direccion_fiscal: "",
  colonia: "",
  codigo_postal: "",
  ciudad: "",
  estado: "",
  sat_regimen_fiscal_id: 1,
  sat_regimen_fiscal__codigo: "601",
  sat_regimen_fiscal__descripcion: "General",
  ...fiscal,
});

const fiscalOf = (name: string) => ({
  direccion_fiscal: `FISCAL ${name}`,
  colonia: `COL ${name}`,
  codigo_postal: "44100",
  ciudad: `CIUDAD ${name}`,
  estado: `ESTADO ${name}`,
});

/** Lo que queda en el envío al usar el domicilio fiscal de ese cliente. */
export const fiscalShipping = (name: string): Shipping => ({
  destinatario: `CONTACTO ${name}`,
  empresaEnvio: `${name} SA`,
  direccionEnvio: `FISCAL ${name}`,
  coloniaEnvio: `COL ${name}`,
  codigoPostalEnvio: "44100",
  ciudadEnvio: `CIUDAD ${name}`,
  estadoEnvio: `ESTADO ${name}`,
});

export const CUSTOMER_IDS = { ALFA: 1, BETA: 2, PARCIAL: 3, VACIO: 4, ESPACIOS: 5, AUSENTE: 99 };

const CUSTOMERS = [
  customer(CUSTOMER_IDS.ALFA, "ALFA", fiscalOf("ALFA")),
  customer(CUSTOMER_IDS.BETA, "BETA", fiscalOf("BETA")),
  customer(CUSTOMER_IDS.PARCIAL, "PARCIAL", { ...fiscalOf("PARCIAL"), colonia: "" }),
  customer(CUSTOMER_IDS.VACIO, "VACIO", {}),
  customer(CUSTOMER_IDS.ESPACIOS, "ESPACIOS", { ...fiscalOf("ESPACIOS"), ciudad: "   " }),
];

/** La dirección de envío guardada en la cotización y en el pedido. */
export const SAVED: Shipping = {
  destinatario: "ALMACEN NORTE",
  empresaEnvio: "BODEGA SA",
  direccionEnvio: "ENVIO 99",
  coloniaEnvio: "ECOL",
  codigoPostalEnvio: "45000",
  ciudadEnvio: "ZAP",
  estadoEnvio: "JAL",
};

const DOCUMENT = {
  id: 7,
  empresa: 1,
  sucursal: 1,
  vendedor: 4,
  moneda: 1,
  cliente_nombre: "CONTACTO GUARDADO",
  cliente_razon_social: "GUARDADO SA",
  destinatario: SAVED.destinatario,
  empresa_envio: SAVED.empresaEnvio,
  telefono_envio: "",
  celular_envio: "",
  direccion_envio: SAVED.direccionEnvio,
  colonia_envio: SAVED.coloniaEnvio,
  codigo_postal: SAVED.codigoPostalEnvio,
  ciudad_envio: SAVED.ciudadEnvio,
  estado_envio: SAVED.estadoEnvio,
  tipo_pedido: 1,
  created_at: "2026-12-01T10:00:00-06:00",
  gran_total: "0.00",
  descuento_global: "0.00",
  ieps: "0.00",
  detalles: [],
  servicios_extras: [],
};

const ORDER_FISCAL = {
  cliente_direccion_fiscal: "",
  cliente_colonia: "",
  cliente_codigo_postal: "",
  cliente_ciudad: "",
  cliente_estado: "",
  cliente_rfc: "AAA010101AAA",
  cliente_regimen_fiscal: 1,
};

const savedAddress = (id: number, cliente: number | null, values: Record<string, string>) => ({
  id,
  cliente,
  empresa: 1,
  activo: true,
  is_default: true,
  empresa_envio: "DIR SA",
  telefono_envio: "",
  celular_envio: "",
  colonia_envio: "COL GUARDADA",
  codigo_postal: "44600",
  ciudad_envio: "GDL",
  estado_envio: "JAL",
  referencias: "",
  ...values,
});

const ORIGIN = "http://harness.test";
let script: string | undefined;

export const openForm = async (
  page: Page,
  form: FormKind,
  {
    cliente = CUSTOMER_IDS.ALFA,
    document = {},
  }: { cliente?: number | null; document?: Record<string, unknown> } = {},
) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "@radix-ui/themes",
      "@/src/features/quotes/components/QuoteForm",
      "@/src/features/quotes/components/QuoteEditForm",
      "@/src/features/orders/components/PedidoMesaControlEditForm",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  // Un borrador sin cliente llega con `cliente` y sus nombres en `null`.
  const names = cliente === null ? { cliente_nombre: null, cliente_razon_social: null } : {};
  const saved = { ...DOCUMENT, ...names, cliente, ...document };
  const responses = {
    "/ventas/cotizaciones/onboarding/": {
      vendedor: { id: 4, username: "ana", email: "ana@example.com", empresa_id: 1 },
      catalogos: {
        formas_pago: [{ value: "03", label: "Transferencia" }],
        metodos_pago: [{ value: "PUE", label: "PUE" }],
        usos_cfdi: [{ value: "G03", label: "G03 - Gastos en general" }],
        colores: [],
        tipos_pedido: [{ value: 1, label: "Pedido de venta" }],
        regimenes_fiscales: [{ value: "601", label: "601 - General" }],
        matriz_compatibilidad: {},
      },
      busqueda: { clientes: CUSTOMERS },
    },
    "/ventas/cotizaciones/7/": { ...saved, estatus: 1 },
    "/ventas/pedidos/7/": { ...ORDER_FISCAL, ...saved, estatus: 1, cotizacion: 70 },
    "/ventas/pedidos/7/editar-mesa-control-contexto/": { editable: true, bloqueos: [] },
    "/catalogo/talla/": [{ id: 1, nombre: "M", activo: true }],
    "/nucleo/monedas/": [
      { id: 1, codigo_iso: "MXN", nombre: "Peso", simbolo: "$", decimales: 2, activo: true },
    ],
    "/nucleo/sat/catalogos/": {
      regimenes_fiscales: [{ id_sat_regimen_fiscal: 1, codigo: "601", descripcion: "General" }],
    },
    "/nucleo/mis-sucursales/": [{ id: 1, codigo: "MTZ", nombre: "MATRIZ" }],
    "/terceros/direcciones-clientes/": [
      savedAddress(1, cliente, { destinatario: "DIR GUARDADA", direccion_envio: "CALLE GUARDADA 5" }),
      ...(cliente === CUSTOMER_IDS.VACIO
        ? []
        : [
            savedAddress(2, CUSTOMER_IDS.VACIO, {
              destinatario: "DIR VACIO",
              direccion_envio: "CALLE VACIO 8",
            }),
          ]),
    ],
  };
  const newCustomer = {
    ...customer(50, "NUEVO", fiscalOf("NUEVO")),
    sat_regimen_fiscal: 1,
  };
  const workspace = { state: { selectedBranch: { id: 1 }, companyLabel: null }, version: 0 };
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `localStorage.setItem("workspace-storage", ${JSON.stringify(JSON.stringify(workspace))});
     window.__form = ${JSON.stringify(form)};
     window.__newCustomer = ${JSON.stringify(newCustomer)};
     window.__responses = ${JSON.stringify(responses)};`,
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
  await expect(fiscalBox(page)).toBeVisible({ timeout: 20_000 });
};

export const fiscalBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Enviar al domicilio fiscal" });

export const shippingInput = (page: Page, field: keyof Shipping) =>
  page.locator(`input[name="${field}"]`);

/** "Dirección guardada...": la opción 1 es del cliente guardado y la 2, de `VACIO`. */
export const savedAddressSelect = (page: Page) =>
  page.locator("select").filter({ hasText: "Dirección guardada" });

export const FIELDS = Object.keys(SAVED) as (keyof Shipping)[];

export const expectShipping = async (page: Page, expected: Shipping) => {
  for (const field of FIELDS) await expect(shippingInput(page, field)).toHaveValue(expected[field]);
};

export const expectShippingEditable = async (page: Page, editable: boolean) => {
  for (const field of FIELDS) {
    await expect(shippingInput(page, field))[editable ? "toBeEnabled" : "toBeDisabled"]();
  }
};

export const typeShipping = async (page: Page, values: Partial<Shipping>) => {
  for (const [field, value] of Object.entries(values)) {
    await shippingInput(page, field as keyof Shipping).fill(value);
  }
};

export const pickCustomer = async (page: Page, name: string) => {
  await page.getByPlaceholder("Buscar Cliente...").fill(name);
  await page.getByRole("option", { name: new RegExp(`${name} SA`) }).click();
};

/** "Agregar nuevo cliente": lo crea y lo deja elegido (`NUEVO`, domicilio completo). */
export const createCustomer = async (page: Page) => {
  await page.getByRole("button", { name: "Agregar nuevo cliente" }).click();
  await page.getByRole("button", { name: "Guardar cliente nuevo" }).click();
};

/** Guarda y devuelve los campos de envío de la petición. */
export const saveAndReadShipping = async (page: Page): Promise<Shipping> => {
  await page.locator('button[type="submit"]').click();
  const readWrites = () =>
    page.evaluate(
      () =>
        (window as unknown as { __writes: { url: string; body: { pedido: Record<string, string> } }[] })
          .__writes,
    );
  await expect.poll(async () => (await readWrites()).length).toBe(1);
  const { pedido } = (await readWrites())[0].body;
  return {
    destinatario: pedido.destinatario,
    empresaEnvio: pedido.empresa_envio,
    direccionEnvio: pedido.direccion_envio,
    coloniaEnvio: pedido.colonia_envio,
    codigoPostalEnvio: pedido.codigo_postal,
    ciudadEnvio: pedido.ciudad_envio,
    estadoEnvio: pedido.estado_envio,
  };
};
