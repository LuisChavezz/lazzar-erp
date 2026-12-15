import { expect, test } from "@playwright/test";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { AxiosError } from "axios";
import { api } from "@/src/api/api";
import { v1_api } from "@/src/api/v1.api";
import { isActionOutcomeUnknown, isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { isJsonContentType, isNonJsonResponseError } from "@/src/utils/assertJsonResponse";
import { defaultQueryRetry } from "@/src/utils/defaultQueryRetry";
import { drfActionErrorMessage, isClientError } from "@/src/utils/drfWriteErrors";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { requestFailureMessage, SERVER_ERROR_MESSAGE } from "@/src/utils/requestFailureMessage";
import { isUnconfirmedFailure } from "@/src/features/credit-notes/utils/creditNoteErrors";
import { mayHaveSavedPacking } from "@/src/features/packing/hooks/useCreatePacking";
import { isUncertainRegisterOutcome } from "@/src/features/rfid-labels/hooks/useRegisterRfidLabel";
import { classifyBatchError } from "@/src/features/rfid-reconciliations/utils/rfidReadResult";
import { uploadPdfErrorMessage } from "@/src/features/supplier-invoices/utils/supplierInvoicePdfErrors";

/**
 * EC-1104 (#553): `v1_api` y `api` rechazan una respuesta EXITOSA que no es
 * JSON (`assertJsonResponse`) en vez de entregar un string como si fueran los
 * datos. Contra un servidor HTTP real: las descargas `blob` y los `204` pasan,
 * los 400/403/409 en JSON llegan igual que antes y el rechazo nunca entra al
 * flujo del 401.
 */

const HTML_PAGE = "<!DOCTYPE html><html><body>Algo salió mal</body></html>";
const PDF_BYTES = Buffer.from("%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n");

type Route = { status: number; contentType?: string; body?: string | Buffer };

const ROUTES: Record<string, Route> = {
  "/json/": { status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) },
  "/json-charset/": {
    status: 200,
    contentType: "application/json; charset=utf-8",
    body: JSON.stringify([{ id: 1 }]),
  },
  "/problem/": { status: 200, contentType: "application/problem+json", body: JSON.stringify({ ok: 1 }) },
  "/html/": { status: 200, contentType: "text/html; charset=utf-8", body: HTML_PAGE },
  "/text/": { status: 200, contentType: "text/plain", body: "Importación completada." },
  "/empty/": { status: 200 },
  "/empty-json/": { status: 200, contentType: "application/json" },
  "/no-content/": { status: 204 },
  "/pdf/": { status: 200, contentType: "application/pdf", body: PDF_BYTES },
  "/bad-request/": {
    status: 400,
    contentType: "application/json",
    body: JSON.stringify({ fecha_fin: ["No puede ser anterior a la fecha de inicio."] }),
  },
  "/bad-request-error/": {
    status: 400,
    contentType: "application/json",
    body: JSON.stringify({ error: "El pedido ya está cancelado." }),
  },
  "/forbidden/": {
    status: 403,
    contentType: "application/json",
    body: JSON.stringify({ detail: "No tienes permiso para cancelar este pedido." }),
  },
  "/conflict/": {
    status: 409,
    contentType: "application/json",
    body: JSON.stringify({ detail: "El pedido cambió mientras lo editabas." }),
  },
};

const hits: string[] = [];
let baseURL = "";
let server: http.Server;
const previousV1 = { baseURL: v1_api.defaults.baseURL, adapter: v1_api.defaults.adapter };
const previousApi = { baseURL: api.defaults.baseURL, adapter: api.defaults.adapter };

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.url ?? "");
    const route = ROUTES[req.url ?? ""];
    if (!route) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.statusCode = route.status;
    if (route.contentType) res.setHeader("Content-Type", route.contentType);
    res.end(route.body);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(v1_api.defaults, { baseURL, adapter: "http" });
  Object.assign(api.defaults, { baseURL, adapter: "http" });
});

test.afterAll(async () => {
  Object.assign(v1_api.defaults, previousV1);
  Object.assign(api.defaults, previousApi);
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const failureOf = (request: Promise<unknown>) =>
  request.then(
    () => {
      throw new Error("La petición debía rechazar");
    },
    (error: unknown) => error,
  );

test.describe("v1_api acepta lo que es JSON o no espera JSON", () => {
  test("JSON, JSON con charset y un tipo +json", async () => {
    await expect(v1_api.get("/json/").then((r) => r.data)).resolves.toEqual({ ok: true });
    await expect(v1_api.get("/json-charset/").then((r) => r.data)).resolves.toEqual([{ id: 1 }]);
    await expect(v1_api.get("/problem/").then((r) => r.data)).resolves.toEqual({ ok: 1 });
  });

  test("un 204 sin cuerpo ni Content-Type (un borrado)", async () => {
    const response = await v1_api.delete("/no-content/");
    expect(response.status).toBe(204);
  });

  test("un 200 vacío CON application/json pasa como lo deja Axios: data === \"\"", async () => {
    const response = await v1_api.get("/empty-json/");
    expect(response.status).toBe(200);
    expect(response.data).toBe("");
  });

  test("una descarga blob o arraybuffer (reportes, PDF fusionado) pasa sin tocar", async () => {
    const blob = await v1_api.get("/pdf/", { responseType: "blob" });
    expect(blob.status).toBe(200);
    const bytes = await v1_api.get<ArrayBuffer>("/pdf/", { responseType: "arraybuffer" });
    expect(Buffer.from(bytes.data).equals(PDF_BYTES)).toBe(true);
  });
});

test.describe("v1_api rechaza la respuesta exitosa que no es JSON", () => {
  for (const [path, label] of [
    ["/html/", "una página HTML con 200"],
    ["/text/", "un text/plain con 200"],
    ["/empty/", "un 200 vacío sin Content-Type"],
  ] as const) {
    test(label, async () => {
      const failure = await failureOf(v1_api.get(path));
      expect(failure).toBeInstanceOf(AxiosError);
      const error = failure as AxiosError;
      expect(error.code).toBe(AxiosError.ERR_BAD_RESPONSE);
      expect(error.response?.status).toBe(200);
      expect(isNonJsonResponseError(error)).toBe(true);
    });
  }

  test("también con responseType: \"json\" explícito", async () => {
    const failure = await failureOf(v1_api.get("/html/", { responseType: "json" }));
    expect(isNonJsonResponseError(failure)).toBe(true);
  });

  test("el rechazo no entra al flujo del 401: una sola petición, sin refresh", async () => {
    hits.length = 0;
    await failureOf(v1_api.get("/html/"));
    expect(hits).toEqual(["/html/"]);
  });
});

test("api (login, refresh, authorize) aplica la misma regla", async () => {
  expect(isNonJsonResponseError(await failureOf(api.post("/html/")))).toBe(true);
  await expect(api.get("/json/").then((r) => r.data)).resolves.toEqual({ ok: true });
});

test("los mensajes de error caen al texto de respaldo, nunca al cuerpo", async () => {
  const html = await failureOf(v1_api.get("/html/"));
  const text = await failureOf(v1_api.get("/text/"));
  for (const error of [html, text]) {
    expect(extractErrorMessage(error, "No se pudieron cargar las sucursales.")).toBe(
      "No se pudieron cargar las sucursales.",
    );
    expect(listErrorMessage(error, "No se pudo cargar la lista.")).toBe("No se pudo cargar la lista.");
    expect(drfActionErrorMessage(error, "No se pudo cancelar.", "No existe.")).toBe("No se pudo cancelar.");
    expect(requestFailureMessage(error)).toBe(SERVER_ERROR_MESSAGE);
  }
});

test("una mutación que recibe un 200 no JSON deja el resultado como desconocido", async () => {
  const failure = await failureOf(v1_api.post("/html/", { motivo: "x" }));
  expect(isActionOutcomeUnknown(failure)).toBe(true);
  expect(isCreateOutcomeUnknown(failure)).toBe(true);
});

test("se reintenta como un 5xx: no es un 4xx definitivo ni un timeout", async () => {
  const failure = await failureOf(v1_api.get("/html/"));
  expect(isClientError(failure)).toBe(false);
  expect(defaultQueryRetry(0, failure)).toBe(true);
});

test.describe("los 400/403/409 en JSON llegan igual que antes", () => {
  test("400 por campo y 400 con { error }", async () => {
    const fieldError = await failureOf(v1_api.get("/bad-request/"));
    expect(isNonJsonResponseError(fieldError)).toBe(false);
    expect((fieldError as AxiosError).code).toBe(AxiosError.ERR_BAD_REQUEST);
    expect(listErrorMessage(fieldError, "respaldo")).toBe("No puede ser anterior a la fecha de inicio.");
    expect(drfActionErrorMessage(fieldError, "respaldo", "404")).toBe(
      "No puede ser anterior a la fecha de inicio.",
    );

    const withError = await failureOf(v1_api.post("/bad-request-error/"));
    expect(extractErrorMessage(withError, "respaldo")).toBe("El pedido ya está cancelado.");
  });

  test("403 y 409 con su detail", async () => {
    const forbidden = await failureOf(v1_api.post("/forbidden/"));
    expect(isNonJsonResponseError(forbidden)).toBe(false);
    expect(drfActionErrorMessage(forbidden, "respaldo", "404")).toBe(
      "No tienes permiso para cancelar este pedido.",
    );
    expect(isActionOutcomeUnknown(forbidden)).toBe(false);

    const conflict = await failureOf(v1_api.post("/conflict/"));
    expect(isNonJsonResponseError(conflict)).toBe(false);
    expect(drfActionErrorMessage(conflict, "respaldo", "404")).toBe("El pedido cambió mientras lo editabas.");
  });
});

test("isJsonContentType: JSON y +json sí, el resto no", () => {
  expect(isJsonContentType("application/json")).toBe(true);
  expect(isJsonContentType("Application/JSON; charset=utf-8")).toBe(true);
  expect(isJsonContentType("application/problem+json")).toBe(true);
  expect(isJsonContentType("application/vnd.api+json; charset=utf-8")).toBe(true);
  expect(isJsonContentType("text/html")).toBe(false);
  expect(isJsonContentType("text/plain")).toBe(false);
  expect(isJsonContentType("application/jsonp")).toBe(false);
  expect(isJsonContentType("application/pdf")).toBe(false);
  expect(isJsonContentType(undefined)).toBe(false);
});

test("isNonJsonResponseError no confunde un 5xx (también ERR_BAD_RESPONSE) ni otros errores", () => {
  const config = { headers: {} } as never;
  const serverError = new AxiosError("Request failed with status code 500", AxiosError.ERR_BAD_RESPONSE, config, null, {
    status: 500,
    statusText: "",
    headers: {},
    config,
    data: HTML_PAGE,
  });
  expect(isNonJsonResponseError(serverError)).toBe(false);
  expect(isNonJsonResponseError(new AxiosError("Network Error", AxiosError.ERR_NETWORK, config))).toBe(false);
  expect(isNonJsonResponseError(new Error("x"))).toBe(false);
});

test("las reglas locales de resultado incierto tratan el 200 no JSON como un 5xx", async () => {
  const failure = await failureOf(v1_api.post("/html/", { x: 1 }));
  // Notas de crédito (emitir, timbrar, conciliar, cancelar), packing y registro RFID.
  expect(isUnconfirmedFailure(failure)).toBe(true);
  expect(mayHaveSavedPacking(failure)).toBe(true);
  expect(isUncertainRegisterOutcome(failure)).toBe(true);
  // La lectura RFID reintenta la tanda en vez de darla por rechazada.
  expect(classifyBatchError(failure, 2).kind).toBe("retry");
  // La subida del PDF de la factura de proveedor da el mensaje de servidor.
  expect(uploadPdfErrorMessage(failure)).toBe("El servidor no pudo guardar el PDF. Intenta de nuevo en unos momentos.");

  // Un 4xx JSON sigue siendo un rechazo definitivo para todas.
  const conflict = await failureOf(v1_api.post("/conflict/"));
  expect(isUnconfirmedFailure(conflict)).toBe(false);
  expect(mayHaveSavedPacking(conflict)).toBe(false);
  expect(isUncertainRegisterOutcome(conflict)).toBe(false);
  expect(classifyBatchError(conflict, 2).kind).not.toBe("retry");
});
