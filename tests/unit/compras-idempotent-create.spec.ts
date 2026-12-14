import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import {
  classifyPendingRetryError,
  pendingCreateCancelledMessage,
  pendingCreateNoAccessMessage,
  pendingCreateNoticeText,
  wordsFor,
  type PendingCreateDocument,
} from "@/src/utils/pendingCreateOutcome";

/**
 * EC-1098: las altas de Compras adoptan el contrato de `Idempotency-Key` de
 * nucleo-erp#1879 (el de finanzas, EC-1031): orden de compra (onboarding y
 * desde necesidades), recepción y factura de proveedor.
 */

const httpError = (status: number, data: unknown, headers: Record<string, string> = {}) =>
  new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers: new AxiosHeaders(headers),
    config: { headers: new AxiosHeaders() },
    data,
  });

const COMPRAS_DOCUMENTS: PendingCreateDocument[] = ["orden de compra", "recepción", "factura de proveedor"];

test.describe("textos del alta pendiente de Compras", () => {
  test("los tres documentos nuevos van en femenino; los de antes no cambian", () => {
    for (const documento of COMPRAS_DOCUMENTS) expect(wordsFor(documento).el).toBe("la");
    expect(wordsFor("factura").el).toBe("la");
    for (const documento of ["pago", "cobro", "surtido", "embarque", "traspaso"] as const) {
      expect(wordsFor(documento).el).toBe("el");
    }
  });

  test("orden de compra", () => {
    expect(pendingCreateNoticeText("orden de compra")).toBe(
      "No llegó la respuesta del servidor: la orden de compra pudo haberse registrado. Para no duplicarla, no se puede registrar otra hasta reintentar este envío.",
    );
    expect(pendingCreateNoAccessMessage("orden de compra")).toBe(
      "La orden de compra se registró, pero ya no tienes acceso a ella.",
    );
    expect(pendingCreateCancelledMessage("orden de compra")).toBe(
      "La orden de compra se registró, pero después fue cancelada.",
    );
  });

  test("recepción y factura de proveedor", () => {
    expect(pendingCreateNoticeText("recepción")).toBe(
      "No llegó la respuesta del servidor: la recepción pudo haberse registrado. Para no duplicarla, no se puede registrar otra hasta reintentar este envío.",
    );
    expect(pendingCreateNoAccessMessage("factura de proveedor")).toBe(
      "La factura de proveedor se registró, pero ya no tienes acceso a ella.",
    );
  });
});

test.describe("X-Error-Code en los reenvíos de Compras", () => {
  const code = (value: string) => ({ "X-Error-Code": value });

  for (const documento of COMPRAS_DOCUMENTS) {
    test(`${documento}: los cuatro códigos`, () => {
      expect(
        classifyPendingRetryError(httpError(409, ["Ocupado."], code("operacion_concurrente")), documento),
      ).toEqual({ kind: "pending", message: "Ocupado." });
      expect(
        classifyPendingRetryError(httpError(400, {}, code("idempotency_key_invalid")), documento),
      ).toEqual({ kind: "failed" });
      // Sin texto en el cuerpo: el propio, en femenino.
      expect(classifyPendingRetryError(httpError(409, {}, code("idempotency_conflict")), documento)).toEqual({
        kind: "resolved",
        message: `La ${documento} registrada con este envío ya fue eliminada.`,
      });
      expect(classifyPendingRetryError(httpError(400, {}, code("idempotency_mismatch")), documento)).toEqual({
        kind: "resolved",
        message: `Esta ${documento} ya se registró con otros datos. Revisa el listado antes de registrar otra.`,
      });
    });
  }

  test("con el texto del backend (`compras/api/views.py`, `finanzas/api/idempotencia.py`)", () => {
    const eliminada = "La orden de compra registrada con este envío ya fue eliminada.";
    expect(
      classifyPendingRetryError(httpError(409, { detail: eliminada }, code("idempotency_conflict")), "orden de compra"),
    ).toEqual({ kind: "resolved", message: eliminada });
    const otros = "Esta recepción ya se registró con otros datos. Revisa el listado antes de registrar otra.";
    expect(
      classifyPendingRetryError(httpError(400, { idempotency_key: [otros] }, code("idempotency_mismatch")), "recepción"),
    ).toEqual({ kind: "resolved", message: otros });
    // Sin encabezado (un proxy que lo quite): el texto femenino también se reconoce.
    expect(classifyPendingRetryError(httpError(409, { detail: eliminada }), "orden de compra")).toEqual({
      kind: "resolved",
      message: eliminada,
    });
    // 404: existe, pero el usuario ya no la ve.
    expect(classifyPendingRetryError(httpError(404, { detail: "Not found." }), "factura de proveedor")).toEqual({
      kind: "resolved",
      message: "La factura de proveedor se registró, pero ya no tienes acceso a ella.",
    });
  });
});
