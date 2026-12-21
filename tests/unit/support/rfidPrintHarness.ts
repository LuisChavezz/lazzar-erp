import fs from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { bundleForBrowser } from "./browserBundle";
import { session } from "./session";

/**
 * Arnés de impresión RFID (EC-1156): monta los componentes REALES en Chromium y
 * simula el backend y Browser Print. Ninguna prueba habla con un agente ni con
 * una impresora: el SDK es falso o, con `realSdk`, es el de `public/vendor` y
 * TODA petición a `127.0.0.1:9100` se responde aquí (nunca se deja retenida,
 * porque al soltarse saldría al agente de la PC).
 */

export interface ZplBatch {
  rfid_mode: boolean;
  etiquetas: { n: number; epc: string; serial: string; barcode_value: string }[];
  zpl_individual: string[];
}

/**
 * Lotes del generador real de nucleo-erp (`RFIDLabelService`, 2888a642): por
 * variante, por producto y sin RFID. `plantillaAntigua` salió del generador de
 * 7a55c64c y se lee como la entrega hoy el detalle (`zpl_rfid_vigente`).
 * `textoSinPuntos` es LAB-000021: su texto visible trae el EPC sin "...".
 */
export const ZPL_FIXTURE = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "tests/unit/support/rfidLabelZplFixture.json"), "utf8"),
) as Record<"variante" | "producto" | "sinRfid" | "plantillaAntigua" | "textoSinPuntos", ZplBatch>;

/** Desenlace de un envío: `silent` nunca llama a sus callbacks; `throw` lanza. */
export type SendOutcome = "ok" | "error" | "silent" | "throw";

const ORIGIN = "https://harness.test";
const API = "/api/v1/wms/etiquetas-rfid";

const FAKE_SDK = `
  window.__sends = [];
  window.__outcomes = [];
  window.__callbacks = [];
  window.BrowserPrint = (function () {
    var device = {
      uid: "ZEBRA-1", name: "Zebra de prueba", connection: "usb",
      send: function (zpl, success, error) {
        window.__sends.push(zpl);
        window.__callbacks.push({ success: success, error: error });
        var outcome = window.__outcomes.shift() || "ok";
        if (outcome === "throw") throw new Error("El agente se cerró");
        if (outcome === "ok") Promise.resolve().then(function () { success(""); });
        if (outcome === "error") Promise.resolve().then(function () { error("Sin papel"); });
      },
    };
    return {
      getDefaultDevice: function (_type, success) { success(window.__noPrinter ? null : device); },
      getLocalDevices: function (success) { success(window.__noPrinter ? [] : [device]); },
    };
  })();
`;

export interface HarnessWindow {
  __sends: string[];
  __copied: string[];
  __outcomes: SendOutcome[];
  __callbacks: { success: (body: string) => void; error: (detail: unknown) => void }[];
  __client: { invalidateQueries: () => Promise<void> };
}

export interface HarnessOptions {
  /** Módulo a montar y expresión JS que lo crea (`h`, `React`, `Entry` y `Session`). */
  entry: string;
  render: string;
  permissions?: string[];
  outcomes?: SendOutcome[];
  noPrinter?: boolean;
  /** Usa el SDK de Zebra real, con el agente simulado por HTTP. */
  realSdk?: boolean;
  /** Cuerpo del detalle (`GET /{id}/`); una función permite cambiarlo entre lecturas. */
  detail?: () => unknown;
  /** Vista previa del alta (`GET onboarding/`) para la cantidad pedida. */
  preview?: (cantidad: number, rfidMode: boolean) => unknown;
  /** Estatus que responde cada `POST onboarding/`; después, 201. */
  registerStatuses?: number[];
  /** Monta en `StrictMode` con el React de desarrollo (doble montaje de efectos). */
  strict?: boolean;
}

const bundles = new Map<string, string>();

export const mountRfid = async (page: Page, options: HarnessOptions) => {
  const bundleKey = `${options.entry}${options.strict ? " strict" : ""}`;
  let bundle = bundles.get(bundleKey);
  if (!bundle) {
    bundle = bundleForBrowser(
      [
        "react", "react-dom/client", "@tanstack/react-query", "next-auth/react", "react-hot-toast",
        "@/src/features/rfid-labels/hooks/useRfidPrintSession", options.entry,
      ],
      {
        aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
        env: { NEXT_PUBLIC_API_URL: `${ORIGIN}/api/v1`, ...(options.strict ? { NODE_ENV: "development" } : {}) },
        stubs: {
          "next/link": `exports.__esModule = true; exports.default = "a";`,
          // El SDK ya está en la página: solo avisa que "cargó".
          "next/script": `exports.__esModule = true; exports.default = function Script(props) {
            require("react").useEffect(function () { if (props.onReady) props.onReady(); }, []);
            return null;
          };`,
        },
      },
    );
    bundles.set(bundleKey, bundle);
  }

  const setup = `
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: function (text) { window.__copied.push(text); return Promise.resolve(); } },
    });
    window.__noPrinter = ${Boolean(options.noPrinter)};
  `;
  const sdk = options.realSdk
    ? fs.readFileSync(path.join(process.cwd(), "public/vendor/browser-print/BrowserPrint-3.1.250.min.js"), "utf8")
    : `${FAKE_SDK} window.__outcomes = ${JSON.stringify(options.outcomes ?? [])};`;
  const harness = `
    var React = window.__modules[0];
    var query = window.__modules[2];
    var Toaster = window.__modules[4].Toaster;
    var Session = window.__modules[5];
    var Entry = window.__modules[6];
    var h = React.createElement;
    var client = new query.QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: 900000, refetchOnWindowFocus: false } },
    });
    window.__client = client;
    var App = ${options.render};
    window.__modules[1].createRoot(document.getElementById("root")).render(
      h(window.__modules[3].SessionProvider,
        { session: ${JSON.stringify(session(options.permissions ?? ["R-WMS-ETIQUETAS", "C-WMS-ETIQUETAS"]))}, refetchOnWindowFocus: false },
        h(query.QueryClientProvider, { client: client },
          h(${options.strict ? "React.StrictMode" : "React.Fragment"}, null, h(App)), h(Toaster))));
  `;
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${[setup, sdk, bundle, harness].map(inline).join("")}</body></html>`;

  const registered: unknown[] = [];
  const writes: string[] = [];
  const statuses = [...(options.registerStatuses ?? [])];

  await page.route("http://127.0.0.1:9100/**", (route) => {
    const headers = { "access-control-allow-origin": "*" };
    const url = route.request().url();
    if (url.includes("/write")) {
      writes.push(JSON.parse(route.request().postDataBuffer()!.toString("utf8")).data);
      return route.fulfill({ headers, body: "" });
    }
    const device = { uid: "ZEBRA-1", name: "Zebra de prueba", connection: "usb", deviceType: "printer", version: 2 };
    return route.fulfill({ headers, body: JSON.stringify(url.includes("/default") ? device : { printer: [device] }) });
  });
  await page.route(`${ORIGIN}/**`, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === `${API}/onboarding/`) {
      if (request.method() === "POST") {
        registered.push(request.postDataJSON());
        return json(statuses.shift() ?? 201, {});
      }
      const preview = options.preview?.(
        Number(url.searchParams.get("cantidad") ?? 1),
        url.searchParams.get("rfid_mode") !== "false",
      );
      return json(200, { q: "", resultados: [], sucursal_ids: null, tiene_seleccion: true, preview });
    }
    if (url.pathname.startsWith(`${API}/`)) return json(200, options.detail?.());
    if (url.pathname.startsWith("/api/")) return json(200, {});
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(ORIGIN);
  expect(errors).toEqual([]);

  return {
    errors,
    /** Cuerpos de cada `POST onboarding/`. */
    registered,
    /** ZPL recibidos por el agente simulado (solo con `realSdk`). */
    writes,
    /** ZPL recibidos por el SDK falso. */
    sends: () => page.evaluate(() => (window as unknown as HarnessWindow).__sends),
    copied: () => page.evaluate(() => (window as unknown as HarnessWindow).__copied),
  };
};
