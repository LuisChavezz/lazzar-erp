import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { readPurchaseOrderHeaderErrors } from "@/src/features/purchase-orders/utils/purchaseOrderHeaderErrors";

/**
 * EC-1087: el alta y la edición de OC muestran el 403 del backend tal cual (el
 * permiso que falta) en vez del texto genérico; el resto no cambia.
 */

const FALLBACK = "Error al registrar la orden de compra";

const httpError = (status: number, data?: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

test("403: el motivo del backend y ningún campo", () => {
  const detail = "No tienes permiso para esta acción (C-COMPRAS-OC).";
  expect(readPurchaseOrderHeaderErrors(httpError(403, { detail }), FALLBACK)).toEqual({
    fieldErrors: {},
    toastMessage: detail,
  });
});

test("403 sin motivo legible: el respaldo", () => {
  expect(readPurchaseOrderHeaderErrors(httpError(403, "<html>Forbidden</html>"), FALLBACK).toastMessage).toBe(
    FALLBACK,
  );
});

test("400 por campo del encabezado: va bajo su campo, como antes", () => {
  const result = readPurchaseOrderHeaderErrors(httpError(400, { referencia: ["Máximo 50 caracteres."] }), FALLBACK);
  expect(result.fieldErrors).toEqual({ referencia: "Máximo 50 caracteres." });
});

test("red o 5xx: el respaldo", () => {
  expect(readPurchaseOrderHeaderErrors(new AxiosError("Network Error", "ERR_NETWORK"), FALLBACK).toastMessage).toBe(
    FALLBACK,
  );
  expect(readPurchaseOrderHeaderErrors(httpError(500, "<html></html>"), FALLBACK).toastMessage).toBe(FALLBACK);
});
