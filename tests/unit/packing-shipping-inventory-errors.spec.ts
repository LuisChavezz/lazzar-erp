import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { parsePackingError } from "@/src/features/packing/hooks/useCreatePacking";
import { isPickingUnavailableError } from "@/src/features/packing/utils/packingUnavailable";
import { parseShipmentError } from "@/src/features/shipping/hooks/useCreateShipping";

/**
 * EC-914: los dos 400 nuevos del backend (#1224) llegan al usuario tal cual.
 * Cuerpos copiados de respuestas reales del backend (string plano por llave).
 */

const axiosResponse = (status: number, data: unknown) =>
  new AxiosError("Request failed", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });
const axios400 = (data: unknown) => axiosResponse(400, data);

test("packing de un picking fuera de APARTADOS: el mensaje del backend, sin recarga", () => {
  const message =
    "El picking PICK-000020 está en PRODUCTO TERMINADO; trasládalo a APARTADOS para empacarlo.";
  const parsed = parsePackingError(axios400({ picking: message }));
  expect(parsed.formError).toBe(message);
  expect(parsed.messages).toEqual([message]);
  // No es un dato desactualizado: el formulario no recarga, muestra el error.
  expect(parsed.staleData).toBe(false);
});

test("despacho sin existencia en el almacén actual: el mensaje del backend, sin recarga", () => {
  const message = "No hay existencia en APARTADOS para despachar BATA EJECUTIVA: faltan 2.";
  const parsed = parseShipmentError(axios400({ despacho_detalle: message }));
  expect(parsed.formError).toBe(message);
  expect(parsed.messages).toEqual([message]);
  expect(parsed.staleData).toBe(false);
});

test("packing con el pendiente cambiado: cada rechazo del backend pide recargar", () => {
  const rechazos = [
    { cajas: ["picking_detalle 11: las cajas suman 6.0000 y lo pendiente de empacar es 10.0000."] },
    { cajas: "La cantidad empacada para picking_detalle 11 excede lo pendiente." },
    { cajas: "El picking_detalle 11 ya no tiene cantidad pendiente por empacar." },
  ];
  expect(rechazos.map((data) => parsePackingError(axios400(data)).staleData)).toEqual([
    true,
    true,
    true,
  ]);
});

test("surtido no disponible: solo el 400 con un mensaje en `picking`", () => {
  expect(
    isPickingUnavailableError(axios400({ picking: "Picking no encontrado o sin acceso." })),
  ).toBe(true);
  expect(
    isPickingUnavailableError(axios400({ picking: ["Picking no encontrado o sin acceso."] })),
  ).toBe(true);
  expect(isPickingUnavailableError(axios400({ detail: "Otro error" }))).toBe(false);
  expect(isPickingUnavailableError(axios400("<html></html>"))).toBe(false);
  expect(isPickingUnavailableError(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(false);
  expect(isPickingUnavailableError(new Error("x"))).toBe(false);
});

test("packing sin confirmar: en español, sin HTML y con «Reintentar envío» (EC-1082)", () => {
  const sinConfirmar = [
    new AxiosError("timeout of 30000ms exceeded", AxiosError.ETIMEDOUT),
    new AxiosError("Network Error", AxiosError.ERR_NETWORK),
    axiosResponse(500, "<!doctype html><html></html>"),
    axiosResponse(502, ""),
    // Un 5xx con JSON tampoco confirma que no se guardó (como en cobros y pagos).
    axiosResponse(500, { detail: "Motivo" }),
  ].map(parsePackingError);
  for (const parsed of sinConfirmar) {
    expect(parsed.unconfirmed).toBe(true);
    expect(parsed.formError).toContain("El embarque pudo haberse registrado: usa «Reintentar envío»");
    expect(parsed.formError).not.toMatch(/<|timeout|Network Error|Request failed/);
  }
});

test("packing rechazado: conserva el mensaje del backend y nunca muestra HTML", () => {
  const html = parsePackingError(axiosResponse(404, "<html>Not found</html>"));
  expect(html.formError).toBe("Error al registrar el embarque.");
  expect(html.unconfirmed).toBe(false);
  expect(parsePackingError(axios400("Mensaje del backend")).formError).toBe("Mensaje del backend");
  expect(parsePackingError(axiosResponse(409, { detail: "Motivo" })).formError).toBe("Motivo");
});
