import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import {
  PENDING_RETRY_LOST_MESSAGE,
  PENDING_RETRY_UNCONFIRMED_MESSAGE,
  classifyPendingRetryError,
} from "@/src/utils/pendingCreateOutcome";

/**
 * EC-1030: qué hace "Reintentar envío" con cada respuesta del reenvío de un alta
 * con `Idempotency-Key` (contrato de nucleo-erp EC-1031; `X-Error-Code`, #1767).
 */

const httpError = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
    data,
  });

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("sin respuesta, timeout, abortada o 5xx: el resultado es desconocido", () => {
  expect(isCreateOutcomeUnknown(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(true);
  expect(isCreateOutcomeUnknown(new AxiosError("timeout", "ETIMEDOUT"))).toBe(true);
  expect(isCreateOutcomeUnknown(new AxiosError("aborted", "ECONNABORTED"))).toBe(true);
  expect(isCreateOutcomeUnknown(httpError(500, {}))).toBe(true);
  expect(isCreateOutcomeUnknown(httpError(503, {}))).toBe(true);
  expect(isCreateOutcomeUnknown(httpError(400, {}))).toBe(false);
  expect(isCreateOutcomeUnknown(httpError(409, {}))).toBe(false);
  expect(isCreateOutcomeUnknown(new Error("otra cosa"))).toBe(false);
});

test("sigue pendiente: otro corte, un 5xx o el 409 de otra operación en curso", () => {
  expect(classifyPendingRetryError(new AxiosError("Network Error", "ERR_NETWORK"), "pago")).toEqual({
    kind: "pending",
    message: PENDING_RETRY_LOST_MESSAGE,
    serverError: false,
  });
  expect(classifyPendingRetryError(httpError(500, {}), "cobro")).toEqual({
    kind: "pending",
    message: PENDING_RETRY_LOST_MESSAGE,
    serverError: true,
  });
  const busy = "Otra operación está modificando estos registros en este momento. Intente de nuevo.";
  expect(classifyPendingRetryError(httpError(409, [busy]), "cobro")).toEqual({ kind: "pending", message: busy });
  // Por el texto, no por la forma: también con `detail`.
  expect(classifyPendingRetryError(httpError(409, { detail: busy }), "pago")).toEqual({ kind: "pending", message: busy });
});

test("sigue pendiente sin respuesta definitiva: 401, 403 o un error que no es de HTTP", () => {
  for (const error of [httpError(401, { detail: "No autenticado." }), httpError(403, { detail: "Sin permiso." }), new Error("x")]) {
    expect(classifyPendingRetryError(error, "pago")).toEqual({
      kind: "pending",
      message: PENDING_RETRY_UNCONFIRMED_MESSAGE,
    });
  }
});

test("se resuelve con el texto del backend: 409 eliminado y 400 de la clave", () => {
  const gone = "El cobro registrado con este envío ya fue eliminado.";
  expect(classifyPendingRetryError(httpError(409, { detail: gone }), "cobro")).toEqual({
    kind: "resolved",
    message: gone,
  });
  const other = "Este pago ya se registró con otros datos. Revisa el listado antes de registrar otro.";
  expect(classifyPendingRetryError(httpError(400, { idempotency_key: [other] }), "pago")).toEqual({
    kind: "resolved",
    message: other,
  });
});

test("un 404 se resuelve con texto propio, nunca con el de DRF", () => {
  expect(
    classifyPendingRetryError(httpError(404, { detail: "No Pago matches the given query." }), "pago"),
  ).toEqual({ kind: "resolved", message: "El pago se registró, pero ya no tienes acceso a él." });
});

test("cualquier otro error es definitivo y se muestra como el alta normal", () => {
  expect(classifyPendingRetryError(httpError(400, { proveedor: ["No es válido."] }), "pago")).toEqual({
    kind: "failed",
  });
  // Otro 409, con cualquier forma: definitivo.
  expect(classifyPendingRetryError(httpError(409, { detail: "El periodo contable está cerrado." }), "cobro")).toEqual({
    kind: "failed",
  });
  expect(classifyPendingRetryError(httpError(409, ["Otra cosa."]), "cobro")).toEqual({ kind: "failed" });
  expect(classifyPendingRetryError(httpError(409, { otra: "forma" }), "pago")).toEqual({ kind: "failed" });
});

test("X-Error-Code decide el resultado, aunque el texto no sea el de siempre", () => {
  const code = (value: string) => ({ "X-Error-Code": value });
  // operacion_concurrente: pendiente, con el texto del backend.
  expect(classifyPendingRetryError(httpError(409, ["Ocupado."], code("operacion_concurrente")), "pago")).toEqual({
    kind: "pending",
    message: "Ocupado.",
  });
  // idempotency_conflict: resuelto, con el texto del backend.
  expect(classifyPendingRetryError(httpError(409, { detail: "Ya no está." }, code("idempotency_conflict")), "cobro")).toEqual({
    kind: "resolved",
    message: "Ya no está.",
  });
  // idempotency_mismatch: resuelto, como antes del encabezado.
  const other = "Este pago ya se registró con otros datos. Revisa el listado antes de registrar otro.";
  expect(
    classifyPendingRetryError(httpError(400, { idempotency_key: [other] }, code("idempotency_mismatch")), "pago"),
  ).toEqual({ kind: "resolved", message: other });
  // Sin `idempotency_key` en el cuerpo, solo el encabezado lo resuelve: el
  // respaldo por texto lo daría por `failed`.
  expect(classifyPendingRetryError(httpError(400, {}, code("idempotency_mismatch")), "pago")).toEqual({
    kind: "resolved",
    message: "Este pago ya se registró con otros datos. Revisa el listado antes de registrar otro.",
  });
  // idempotency_key_invalid: no se guardó nada, aunque traiga `idempotency_key`.
  expect(
    classifyPendingRetryError(
      httpError(400, { idempotency_key: ["La clave no es válida."] }, code("idempotency_key_invalid")),
      "cobro",
    ),
  ).toEqual({ kind: "failed" });
  // El nombre del encabezado no distingue mayúsculas (axios lo normaliza).
  expect(
    classifyPendingRetryError(httpError(409, ["Ocupado."], { "x-error-code": "operacion_concurrente" }), "pago"),
  ).toEqual({ kind: "pending", message: "Ocupado." });
});

test("X-Error-Code sin texto en el cuerpo usa el texto propio", () => {
  expect(classifyPendingRetryError(httpError(409, {}, { "X-Error-Code": "operacion_concurrente" }), "pago")).toEqual({
    kind: "pending",
    message: "Otra operación está modificando estos registros en este momento. Intente de nuevo.",
  });
  expect(classifyPendingRetryError(httpError(409, {}, { "X-Error-Code": "idempotency_conflict" }), "cobro")).toEqual({
    kind: "resolved",
    message: "El cobro registrado con este envío ya fue eliminado.",
  });
});

test("sin X-Error-Code (o con uno desconocido) se clasifica por el texto, como antes", () => {
  const busy = "Otra operación está modificando estos registros en este momento. Intente de nuevo.";
  for (const headers of [{}, { "X-Error-Code": "otro_codigo" }] as Record<string, string>[]) {
    expect(classifyPendingRetryError(httpError(409, [busy], headers), "pago")).toEqual({ kind: "pending", message: busy });
    expect(classifyPendingRetryError(httpError(409, ["Otra cosa."], headers), "pago")).toEqual({ kind: "failed" });
  }
});

test("la clave es un UUID v4 nuevo cada vez, también sin crypto.randomUUID", () => {
  const first = newIdempotencyKey();
  expect(first).toMatch(UUID_V4);
  expect(newIdempotencyKey()).not.toBe(first);

  const original = crypto.randomUUID;
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  try {
    const keys = Array.from({ length: 50 }, newIdempotencyKey);
    for (const key of keys) expect(key).toMatch(UUID_V4);
    expect(new Set(keys).size).toBe(keys.length);
  } finally {
    Object.defineProperty(crypto, "randomUUID", { value: original, configurable: true });
  }
});
