import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { NETWORK_ERROR_MESSAGE, SERVER_ERROR_MESSAGE } from "@/src/utils/requestFailureMessage";
import { REQUEST_TIMEOUT_MESSAGE } from "@/src/utils/requestTimeout";

/**
 * EC-1101: el mensaje y el criterio de "Reintentar" que comparten los diálogos
 * de detalle de WMS (extraídos del encuadre RFID, EC-1099). Nunca el texto de
 * axios ni HTML; el motivo del backend en 403/400/409; "Intenta de nuevo" y
 * "Reintentar" solo en red, timeout, 5xx, 408 y 429.
 */

const httpError = (status: number, data?: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

const NETWORK = () => new AxiosError("Network Error", "ERR_NETWORK");
const TIMEOUT = () => new AxiosError("timeout of 30000ms exceeded", "ETIMEDOUT");
const HTML = "<!DOCTYPE html><html><body>Server Error (500)</body></html>";

const transfer = { subject: "el traspaso", forbiddenFallback: "No tienes acceso a este traspaso o ya no existe." };
const message = (error: unknown) => detailLoadErrorMessage(error, transfer);

/** Nada del texto crudo de axios ni de una página HTML. */
const expectNoRawText = (text: string) => {
  expect(text).not.toMatch(/Network Error|timeout of|Request failed with status code|<html|<!DOCTYPE/i);
};

test.describe("isRetryableLoadError", () => {
  test("red, timeout, 5xx, 408 y 429 se pueden reintentar", () => {
    for (const error of [NETWORK(), TIMEOUT(), httpError(500), httpError(503, { detail: "x" }), httpError(408), httpError(429)]) {
      expect(isRetryableLoadError(error)).toBe(true);
    }
  });

  test("ningún otro 4xx ni un error que no es de axios", () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(isRetryableLoadError(httpError(status, { detail: "x" }))).toBe(false);
    }
    expect(isRetryableLoadError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isRetryableLoadError(undefined)).toBe(false);
  });
});

test.describe("detailLoadErrorMessage", () => {
  test("sin respuesta legible: el motivo en español, nunca el de axios", () => {
    expect(message(NETWORK())).toBe(NETWORK_ERROR_MESSAGE);
    expect(message(TIMEOUT())).toBe(REQUEST_TIMEOUT_MESSAGE);
    expect(message(httpError(502, HTML))).toBe(SERVER_ERROR_MESSAGE);
    expect(message(httpError(500))).toBe(SERVER_ERROR_MESSAGE);
  });

  test("un 5xx con cuerpo, 408 y 429: el respaldo con Intenta de nuevo", () => {
    for (const error of [httpError(503, { detail: "simulado" }), httpError(408, {}), httpError(429, {})]) {
      expect(message(error)).toBe("No se pudo cargar el traspaso. Intenta de nuevo.");
    }
  });

  test("un 403: el motivo del backend tal cual", () => {
    expect(message(httpError(403, { detail: "No tienes permiso para consultar esta información." }))).toBe(
      "No tienes permiso para consultar esta información.",
    );
    expect(message(httpError(403, { non_field_errors: ["Sin acceso a la sucursal."] }))).toBe(
      "Sin acceso a la sucursal.",
    );
  });

  test("un 403 sin motivo legible: el respaldo de permiso, sin Intenta de nuevo", () => {
    for (const body of [undefined, {}, { detail: "   " }, { detail: HTML }, HTML]) {
      expect(message(httpError(403, body))).toBe("No tienes acceso a este traspaso o ya no existe.");
    }
  });

  test("400 y 409: el mensaje del backend tal cual (detail, non_field_errors o un campo)", () => {
    expect(message(httpError(400, { detail: "Parámetro inválido." }))).toBe("Parámetro inválido.");
    expect(message(httpError(400, { permiso: "No tienes permiso para esta acción." }))).toBe(
      "No tienes permiso para esta acción.",
    );
    expect(message(httpError(409, { non_field_errors: ["El traspaso cambió."] }))).toBe("El traspaso cambió.");
    expect(message(httpError(409, { estatus: ["Ya está cancelado."] }))).toBe("Ya está cancelado.");
  });

  test("400/409 sin mensaje legible y otro 4xx: el respaldo, sin Intenta de nuevo", () => {
    for (const [status, body] of [
      [400, HTML],
      [400, { detail: "  " }],
      [409, {}],
      [422, { detail: "x" }],
      [401, { detail: "x" }],
    ] as const) {
      const text = message(httpError(status, body));
      expect(text).toBe("No se pudo cargar el traspaso.");
      expectNoRawText(text);
    }
  });

  test("un error que no es de axios: el respaldo, nunca su texto", () => {
    expect(message(new Error("Cannot read properties of undefined (reading 'folio')"))).toBe(
      "No se pudo cargar el traspaso.",
    );
  });

  test("con id, el respaldo lleva el número y un motivo concreto va detrás", () => {
    const withId = { ...transfer, id: 154 };
    expect(detailLoadErrorMessage(httpError(503, { detail: "x" }), withId)).toBe(
      "No se pudo cargar el traspaso #154. Intenta de nuevo.",
    );
    expect(detailLoadErrorMessage(httpError(403, { detail: "Sin permiso." }), withId)).toBe(
      "No se pudo cargar el traspaso #154. Sin permiso.",
    );
    expect(detailLoadErrorMessage(httpError(422), withId)).toBe("No se pudo cargar el traspaso #154.");
  });

  test("rejectionMessage: un 400 armado por el endpoint gana; sin él, el de siempre", () => {
    const joined = (error: unknown) =>
      error instanceof AxiosError && error.response?.data?.sucursal ? "Uno · Dos" : undefined;
    const context = { ...transfer, rejectionMessage: joined };
    expect(detailLoadErrorMessage(httpError(400, { sucursal: "Uno", otro: "Dos" }), context)).toBe("Uno · Dos");
    expect(detailLoadErrorMessage(httpError(409, { detail: "Conflicto." }), context)).toBe("Conflicto.");
    // Un 403 no pasa por `rejectionMessage`.
    expect(detailLoadErrorMessage(httpError(403, { sucursal: "x" }), context)).toBe(transfer.forbiddenFallback);
  });

  test("un `{ error }` legible del backend se muestra tal cual, en cualquier estado", () => {
    expect(message(httpError(500, { error: "Inventario bloqueado por cierre." }))).toBe(
      "Inventario bloqueado por cierre.",
    );
    expect(message(httpError(503, { error: "Mantenimiento programado." }))).toBe("Mantenimiento programado.");
    expect(message(httpError(422, { error: "Sucursal no válida." }))).toBe("Sucursal no válida.");
    expect(message(httpError(403, { error: "Sin acceso a la sucursal." }))).toBe("Sin acceso a la sucursal.");
    // El `detail` de un 403 gana; un 400/409 lee `error` como cualquier campo.
    expect(message(httpError(403, { detail: "Sin permiso.", error: "Otro." }))).toBe("Sin permiso.");
    expect(message(httpError(400, { error: "Parámetro inválido." }))).toBe("Parámetro inválido.");
    expect(detailLoadErrorMessage(httpError(500, { error: "Bloqueado." }), { ...transfer, id: 154 })).toBe(
      "No se pudo cargar el traspaso #154. Bloqueado.",
    );
  });

  test("un `{ error }` ilegible (HTML, en blanco o no texto) cae en el respaldo", () => {
    for (const body of [{ error: HTML }, { error: "   " }, { error: ["lista"] }, { error: 42 }]) {
      const text = message(httpError(503, body));
      expect(text).toBe("No se pudo cargar el traspaso. Intenta de nuevo.");
      expectNoRawText(text);
    }
    expect(message(httpError(422, { error: HTML }))).toBe("No se pudo cargar el traspaso.");
    expect(message(httpError(403, { error: HTML }))).toBe(transfer.forbiddenFallback);
  });

  test("rejectionMessage ilegible (HTML o en blanco): el de siempre", () => {
    const context = { ...transfer, rejectionMessage: () => HTML };
    expect(detailLoadErrorMessage(httpError(400, { detail: "Parámetro inválido." }), context)).toBe(
      "Parámetro inválido.",
    );
  });
});
