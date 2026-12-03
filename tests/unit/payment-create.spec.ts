import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { parsePagoError } from "@/src/features/payments/hooks/useCreatePago";
import { PagoFormSchema, createPagoForm } from "@/src/features/payments/schemas/payment.schema";
import { buildPagoPayload } from "@/src/features/payments/utils/buildPagoPayload";
import {
  getPaymentCxpBlockReason,
  paymentCurrencyLock,
} from "@/src/features/payments/utils/paymentWizard";
import { rewriteDocumentIds } from "@/src/utils/documentIdMessages";

/**
 * EC-1013: alta de pago como asistente. La moneda se compara por id (cuentas,
 * CxP y la cuenta bancaria), y los 400 que nombran una CxP por id caen en su
 * línea y con el folio de su factura (nucleo-erp#1549, #1556).
 */

const http400 = (data: unknown): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError("Bad Request", "ERR_BAD_REQUEST", config, undefined, {
    status: 400,
    statusText: "Bad Request",
    headers: {},
    config,
    data,
  });
};

const LINES = [
  { cxp: 4, factura_folio: "QA-EC133-2" },
  { cxp: 13, factura_folio: "TEST-0001" },
];

const line = (cxp: number, moneda_id: number | null, moneda_codigo: string | null) => ({
  cxp,
  saldo: "10.00",
  moneda_id,
  moneda_codigo,
  factura_folio: `F-${cxp}`,
  importe_aplicado: "10.00",
  observaciones: "",
});

test.describe("errores del alta", () => {
  test("CxP repetida: en su línea, con el folio, no como «Línea 1»", () => {
    const parsed = parsePagoError(
      http400({ pago_detalles: ["La CxP 13 aparece más de una vez en el pago."] }),
      LINES,
    );
    expect(parsed.lineErrors).toEqual({
      1: { _form: "La factura TEST-0001 aparece más de una vez en el pago." },
    });
    expect(parsed.messages).toEqual(["Línea 2: La factura TEST-0001 aparece más de una vez en el pago."]);
  });

  test("moneda de la cuenta: en el campo de la cuenta, con el folio", () => {
    const parsed = parsePagoError(
      http400({ cuenta_bancaria: ["La CxP 4 está en otra moneda que la cuenta bancaria."] }),
      LINES,
    );
    expect(parsed.fieldErrors.cuenta_bancaria).toBe(
      "La factura QA-EC133-2 está en otra moneda que la cuenta bancaria.",
    );
  });

  test("saldo excedido y CxP no encontrada: en su línea", () => {
    const parsed = parsePagoError(
      http400({ pago_detalles: ["Importe 2.00 excede saldo 1.00 de la CxP 13."] }),
      LINES,
    );
    expect(parsed.lineErrors[1]._form).toBe("Importe 2.00 excede saldo 1.00 de la factura TEST-0001.");
    const missing = parsePagoError(http400({ pago_detalles: ["CxP 13 no encontrada."] }), LINES);
    expect(missing.lineErrors[1]._form).toBe("Factura TEST-0001 no encontrada.");
  });

  test("un id que no se envió queda tal cual y va al banner", () => {
    const parsed = parsePagoError(http400({ pago_detalles: ["CxP 99 no encontrada."] }), LINES);
    expect(parsed.formError).toBe("CxP 99 no encontrada.");
    expect(parsed.lineErrors).toEqual({});
  });

  test("varias sucursales: al banner", () => {
    const parsed = parsePagoError(
      http400({ sucursal: ["Las facturas son de varias sucursales: haz un pago por sucursal."] }),
      LINES,
    );
    expect(parsed.formError).toBe("Las facturas son de varias sucursales: haz un pago por sucursal.");
  });

  test("varios ids en el mismo mensaje: concuerda el plural", () => {
    const folios = new Map([
      [4, "A-1"],
      [13, "B-2"],
    ]);
    expect(rewriteDocumentIds("La CxP 4, 13 aparece más de una vez en el pago.", "CxP", folios)).toBe(
      "Las facturas A-1, B-2 aparecen más de una vez en el pago.",
    );
  });
});

test.describe("moneda por id", () => {
  test("el Paso 1 fija la moneda con la primera CxP y bloquea las demás", () => {
    const lock = paymentCurrencyLock([{ moneda_id: 1 }]);
    expect(lock).toBe(1);
    expect(paymentCurrencyLock([])).toBeUndefined();
    expect(getPaymentCxpBlockReason({ moneda_id: 1, moneda_codigo: "MXN" }, lock, "MXN")).toBeNull();
    // Mismo código, otra moneda (una global y una privada): se bloquea.
    expect(getPaymentCxpBlockReason({ moneda_id: 7, moneda_codigo: "MXN" }, lock, "MXN")).toContain(
      "regístrala en otro pago",
    );
    expect(getPaymentCxpBlockReason({ moneda_id: 2, moneda_codigo: "USD" }, lock, null)).toBe(
      "Está en otra moneda que el pago: regístrala en otro pago.",
    );
    expect(getPaymentCxpBlockReason({ moneda_id: null, moneda_codigo: null }, undefined, null)).toContain(
      "no tiene moneda",
    );
  });

  test("el esquema rechaza mezclar monedas y una cuenta de otra moneda, por id", () => {
    const base = { ...createPagoForm(8, [line(4, 1, "MXN")]), cuenta_bancaria: 3, cuenta_moneda: 1 };
    expect(PagoFormSchema.safeParse(base).success).toBe(true);

    const otraCuenta = PagoFormSchema.safeParse({ ...base, cuenta_moneda: 7 });
    expect(otraCuenta.success).toBe(false);
    expect(otraCuenta.error?.issues.map((issue) => issue.path.join("."))).toEqual(["cuenta_bancaria"]);

    const mezcla = PagoFormSchema.safeParse({
      ...base,
      pago_detalles: [line(4, 1, "MXN"), line(13, 7, "MXN")],
    });
    expect(mezcla.error?.issues.map((issue) => issue.path.join("."))).toContain("pago_detalles");
  });

  test("la moneda de la cuenta no viaja al API", () => {
    const values = { ...createPagoForm(8, [line(4, 1, "MXN")]), cuenta_bancaria: 3, cuenta_moneda: 1 };
    const payload = buildPagoPayload(values);
    expect(payload).not.toHaveProperty("cuenta_moneda");
    expect(payload.pago_detalles).toEqual([{ cxp: 4, importe_aplicado: "10.00", observaciones: null }]);
    expect(payload.total_pagado).toBe("10.00");
  });
});
