import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { parseShipmentError } from "@/src/features/shipping/hooks/useCreateShipping";
import { shippingOnboardingErrorMessage } from "@/src/features/shipping/hooks/useShippingOnboarding";
import { parseSupplierInvoiceError } from "@/src/features/supplier-invoices/utils/parseSupplierInvoiceError";
import { NETWORK_ERROR_MESSAGE, SERVER_ERROR_MESSAGE } from "@/src/utils/requestFailureMessage";

/**
 * EC-1087: el alta de envío, el onboarding del envío y la factura de proveedor
 * nunca muestran "Network Error", el texto del timeout de axios ni la página
 * HTML de un 500. Sin respuesta legible dicen que el documento PUDO guardarse
 * (no llevan `Idempotency-Key`); los 400 siguen tal cual.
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
const HTML_500 = () => httpError(500, "<!DOCTYPE html><html><body>Server Error (500)</body></html>");
const RAW = /Network Error|timeout of|<html|<!DOCTYPE/i;

test.describe("alta de envío", () => {
  for (const [name, make] of [
    ["red", NETWORK],
    ["timeout", TIMEOUT],
    ["500 con HTML", HTML_500],
  ] as const) {
    test(`${name}: resultado desconocido, en español y sin texto crudo`, () => {
      const parsed = parseShipmentError(make());
      expect(parsed.unconfirmed).toBe(true);
      expect(parsed.formError).toContain("El envío pudo haberse registrado");
      expect(parsed.formError).not.toMatch(RAW);
      expect(parsed.messages.join(" ")).not.toMatch(RAW);
    });
  }

  test("400 en texto plano legible: tal cual; HTML en un 4xx: el respaldo", () => {
    expect(parseShipmentError(httpError(400, "Packing cancelado.")).formError).toBe("Packing cancelado.");
    const html = parseShipmentError(httpError(400, "<html>Bad</html>"));
    expect(html.formError).toBe("Error al registrar el envío.");
    expect(html.messages).toEqual([]);
    expect(html.unconfirmed).toBe(false);
  });

  test("400 de servicio: el mensaje del backend, sin marcar resultado desconocido", () => {
    const message = "Debe enviar al menos una línea para despachar.";
    const parsed = parseShipmentError(httpError(400, { despacho_detalle: message }));
    expect(parsed.formError).toBe(message);
    expect(parsed.unconfirmed).toBe(false);
  });
});

test.describe("onboarding del envío", () => {
  test("red y 500 con HTML: el texto en español, no el del embarque ni el crudo", () => {
    expect(shippingOnboardingErrorMessage(NETWORK())).toBe(NETWORK_ERROR_MESSAGE);
    expect(shippingOnboardingErrorMessage(HTML_500())).toBe(SERVER_ERROR_MESSAGE);
  });

  test("400 del backend: su mensaje; texto HTML en un 4xx: el respaldo", () => {
    expect(
      shippingOnboardingErrorMessage(httpError(400, { packing: "Packing no encontrado o sin acceso." })),
    ).toBe("Packing no encontrado o sin acceso.");
    expect(shippingOnboardingErrorMessage(httpError(400, "<html></html>"))).toMatch(/^Puede que el embarque/);
  });
});

test.describe("factura de proveedor", () => {
  const UNKNOWN = "La factura pudo haberse guardado: revisa el listado.";

  for (const [name, make] of [
    ["red", NETWORK],
    ["timeout", TIMEOUT],
    ["500 con HTML", HTML_500],
  ] as const) {
    test(`${name}: resultado desconocido con el texto de la operación, sin texto crudo`, () => {
      const parsed = parseSupplierInvoiceError(make(), "Error al guardar.", UNKNOWN);
      expect(parsed.unconfirmed).toBe(true);
      expect(parsed.formError).toContain(UNKNOWN);
      expect(parsed.formError).not.toMatch(RAW);
      expect(parsed.messages.join(" ")).not.toMatch(RAW);
    });
  }

  test("sin texto de la operación: uno genérico que no afirma que no se guardó", () => {
    const parsed = parseSupplierInvoiceError(NETWORK());
    expect(parsed.formError).toMatch(/pudo haberse aplicado/);
  });

  test("400 sigue tal cual y no marca resultado desconocido", () => {
    const parsed = parseSupplierInvoiceError(httpError(400, { folio: ["Ya existe."] }), "Error al guardar.", UNKNOWN);
    expect(parsed.fieldErrors.folio).toBe("Ya existe.");
    expect(parsed.unconfirmed).toBe(false);
  });

  test("403 con detail: tal cual", () => {
    const detail = "No tienes permiso para modificar datos de finanzas.";
    expect(parseSupplierInvoiceError(httpError(403, { detail })).formError).toBe(detail);
  });

  test("4xx con HTML o vacío: el respaldo, nunca el texto de axios", () => {
    expect(parseSupplierInvoiceError(httpError(400, "<html></html>"), "Error al guardar.").formError).toBe(
      "Error al guardar.",
    );
    expect(parseSupplierInvoiceError(httpError(404), "Error al guardar.").formError).toBe("Error al guardar.");
  });
});

test.describe("5xx con mensaje legible (EC-1087)", () => {
  const JSON_500 = () => httpError(500, { detail: "Error al generar la cuenta por pagar." });

  test("factura de proveedor: muestra el mensaje junto al aviso de resultado desconocido", () => {
    const parsed = parseSupplierInvoiceError(JSON_500(), "Error al guardar.", "La factura pudo haberse guardado.");
    expect(parsed.unconfirmed).toBe(true);
    expect(parsed.formError).toBe(
      "El servidor respondió con un error: Error al generar la cuenta por pagar. La factura pudo haberse guardado.",
    );
  });

  test("alta de envío: igual", () => {
    const parsed = parseShipmentError(httpError(500, { error: "Fallo al costear la salida" }));
    expect(parsed.formError).toMatch(/^El servidor respondió con un error: Fallo al costear la salida\. El envío pudo haberse registrado/);
  });

  test("un 5xx con HTML conserva el texto de respaldo", () => {
    expect(parseSupplierInvoiceError(HTML_500(), "x", "y").formError).toBe("El servidor respondió con un error. y");
  });
});
