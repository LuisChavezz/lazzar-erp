import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { drfToastMessage } from "@/src/utils/toastDrfError";
import { NETWORK_ERROR_MESSAGE, SERVER_ERROR_MESSAGE } from "@/src/utils/requestFailureMessage";
import { REQUEST_TIMEOUT_MESSAGE } from "@/src/utils/requestTimeout";

/**
 * EC-1087: `drfToastMessage` (lo que pinta `toastDrfError`) muestra el mensaje
 * del backend en 400, 403, 404 y 409, y un texto en español cuando no hay
 * respuesta legible; nunca "Network Error" ni una página HTML.
 */

const FALLBACK = "Error al confirmar la orden de compra";

const httpError = (status: number, data?: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

test("403: el motivo del backend, no el texto genérico", () => {
  const detail = "No tienes permiso para esta acción (A-COMPRAS-OC).";
  expect(drfToastMessage(httpError(403, { detail }), FALLBACK)).toBe(detail);
  expect(drfToastMessage(httpError(403, "<html>Forbidden</html>"), FALLBACK)).toBe(FALLBACK);
  // Una llave de campo cualquiera no describe un 403.
  expect(drfToastMessage(httpError(403, { estatus: "x" }), FALLBACK)).toBe(FALLBACK);
});

test("400: el primer mensaje, plano o anidado por renglón", () => {
  expect(drfToastMessage(httpError(400, { estatus: "La orden ya no puede aceptarse." }), FALLBACK)).toBe(
    "La orden ya no puede aceptarse.",
  );
  expect(drfToastMessage(httpError(400, { detalle: [{}, { cantidad: ["Mayor a 0."] }] }), FALLBACK)).toBe(
    "Renglón 2: Mayor a 0.",
  );
  expect(drfToastMessage(httpError(400, {}), FALLBACK)).toBe(FALLBACK);
});

test("404 y 409: su detail; sin detail legible, el respaldo", () => {
  expect(drfToastMessage(httpError(404, { detail: "Orden de compra no encontrada." }), FALLBACK)).toBe(
    "Orden de compra no encontrada.",
  );
  expect(drfToastMessage(httpError(409, { detail: "Otra operación está en curso." }), FALLBACK)).toBe(
    "Otra operación está en curso.",
  );
  expect(drfToastMessage(httpError(404, { detail: "   " }), FALLBACK)).toBe(FALLBACK);
  expect(drfToastMessage(httpError(409, { estatus: "x" }), FALLBACK)).toBe(FALLBACK);
});

test("sin respuesta legible: español, nunca el texto de axios ni HTML", () => {
  expect(drfToastMessage(new AxiosError("Network Error", "ERR_NETWORK"), FALLBACK)).toBe(NETWORK_ERROR_MESSAGE);
  expect(drfToastMessage(new AxiosError("timeout of 30000ms exceeded", "ETIMEDOUT"), FALLBACK)).toBe(
    REQUEST_TIMEOUT_MESSAGE,
  );
  expect(drfToastMessage(httpError(500, "<!DOCTYPE html><html>Server Error</html>"), FALLBACK)).toBe(
    SERVER_ERROR_MESSAGE,
  );
  expect(drfToastMessage(httpError(502, ""), FALLBACK)).toBe(SERVER_ERROR_MESSAGE);
});

test("un 5xx con JSON o un error que no es de axios: el respaldo", () => {
  expect(drfToastMessage(httpError(500, { error: "x" }), FALLBACK)).toBe(FALLBACK);
  expect(drfToastMessage(new Error("boom"), FALLBACK)).toBe(FALLBACK);
});
