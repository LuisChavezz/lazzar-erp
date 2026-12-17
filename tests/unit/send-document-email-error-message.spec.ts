import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { sendDocumentEmailErrorMessage } from "@/src/features/google/utils/sendDocumentEmailErrorMessage";
import { NETWORK_ERROR_MESSAGE } from "@/src/utils/requestFailureMessage";

/**
 * EC-1134: el toast de error al enviar el correo de una factura, cotización u
 * orden de compra. El `error` de Gmail gana, luego el cuerpo de DRF
 * (`drfToastMessage`) y, fuera de axios, el mensaje propio del hook.
 */

const FALLBACK = "No se pudo enviar el correo de la factura.";

const httpError = (status: number, data?: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

test("Gmail: su `error` de texto, también en el 502 de una caída", () => {
  const caida = "Gmail no respondió. Inténtalo de nuevo.";
  expect(sendDocumentEmailErrorMessage(httpError(502, { ok: false, error: caida }), FALLBACK)).toBe(caida);
  const reconectar = "Conecta tu cuenta de Google primero para usar Gmail.";
  expect(
    sendDocumentEmailErrorMessage(httpError(400, { error: reconectar, reconnect_required: true }), FALLBACK),
  ).toBe(reconectar);
  // Un `error` vacío o que no es texto no cuenta: sigue la regla de DRF.
  expect(sendDocumentEmailErrorMessage(httpError(502, { ok: false, error: "  " }), FALLBACK)).toBe(FALLBACK);
  expect(sendDocumentEmailErrorMessage(httpError(502, { ok: false, error: 1 }), FALLBACK)).toBe(FALLBACK);
});

test("DRF: el `detail` del 403 y del 404 del documento, y el 400 por campo", () => {
  const permiso = "No tienes permiso para esta acción (E-FIN-FACTURAS).";
  expect(sendDocumentEmailErrorMessage(httpError(403, { detail: permiso }), FALLBACK)).toBe(permiso);
  expect(sendDocumentEmailErrorMessage(httpError(404, { detail: "Factura no encontrada." }), FALLBACK)).toBe(
    "Factura no encontrada.",
  );
  expect(
    sendDocumentEmailErrorMessage(
      httpError(400, { documento_id: ["Requerido cuando se envía `documento_tipo`."] }),
      FALLBACK,
    ),
  ).toBe("Requerido cuando se envía `documento_tipo`.");
  // Sin respuesta: el texto de red en español, no "Network Error".
  expect(sendDocumentEmailErrorMessage(new AxiosError("Network Error", "ERR_NETWORK"), FALLBACK)).toBe(
    NETWORK_ERROR_MESSAGE,
  );
});

test("Fuera de axios: el mensaje propio del hook", () => {
  const stale = "La factura cambió desde que preparaste el correo, así que no se envió.";
  expect(sendDocumentEmailErrorMessage(new Error(stale), FALLBACK)).toBe(stale);
  expect(sendDocumentEmailErrorMessage("cualquier cosa", FALLBACK)).toBe(FALLBACK);
});
