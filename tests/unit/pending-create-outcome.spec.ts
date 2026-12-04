import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import {
  PENDING_RETRY_LOST_MESSAGE,
  classifyPendingRetryError,
} from "@/src/utils/pendingCreateOutcome";

/**
 * EC-1030: qué hace "Reintentar envío" con cada respuesta del reenvío de un alta
 * con `Idempotency-Key` (contrato de nucleo-erp EC-1031).
 */

const httpError = (status: number, data: unknown) =>
  new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers: {},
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
  });
  expect(classifyPendingRetryError(httpError(500, {}), "cobro").kind).toBe("pending");
  const busy = "Otra operación está modificando estos registros en este momento. Intente de nuevo.";
  expect(classifyPendingRetryError(httpError(409, [busy]), "cobro")).toEqual({ kind: "pending", message: busy });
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
  expect(classifyPendingRetryError(httpError(403, { detail: "Sin permiso." }), "cobro")).toEqual({
    kind: "failed",
  });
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
