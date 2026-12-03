import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { parseCobroError } from "@/src/features/collections/hooks/useSaveCobro";
import {
  CobroDraftFormSchema,
  CobroFormSchema,
  createEmptyCobroForm,
} from "@/src/features/collections/schemas/createCobro.schema";
import { getCobroStepCxcBlockReason } from "@/src/features/collections/utils/cobroWizard";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";

/**
 * EC-1013: alta de cobro como asistente. La moneda se compara por id (como
 * nucleo-erp#1549) y los 400 que nombran una CxC por id caen en su línea con el
 * folio de su factura. Un borrador sin facturas se sigue guardando.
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

const cxc = (id: number, moneda_id: number, moneda_codigo: string): CuentaPorCobrar =>
  ({
    id,
    factura_folio: `F-${id}`,
    saldo: "1.00",
    moneda_id,
    moneda_codigo,
    estatus: "Pendiente",
    cobrable: true,
    factura_cfdi_cancelado: false,
    factura_cfdi_cancelacion_solicitada: false,
    factura_cfdi_pendiente: false,
    motivo_no_cobrable: null,
  }) as unknown as CuentaPorCobrar;

const line = (id: number, moneda_id: number | null, moneda_codigo: string) => ({
  cxc: id,
  saldo: "1.00",
  moneda_id,
  moneda_codigo,
  factura_folio: `F-${id}`,
  importe_aplicado: "1.00",
  observaciones: "",
});

const FOLIOS = { folioByCxc: new Map([[228, "F-00097"], [227, "F-00096"]]) };

test.describe("errores del guardado", () => {
  test("moneda de la cuenta: con el folio, no con el id", () => {
    const parsed = parseCobroError(
      http400({ cuenta_bancaria: ["La CxC 227 está en otra moneda que la cuenta bancaria."] }),
      [228, 227],
      FOLIOS,
    );
    expect(parsed.fieldErrors.cuenta_bancaria).toBe(
      "La factura F-00096 está en otra moneda que la cuenta bancaria.",
    );
  });

  test("CxC repetida y saldo excedido: en su línea y con el folio", () => {
    const repetida = parseCobroError(
      http400({ cobro_detalles: ["La CxC 227 aparece más de una vez en el cobro."] }),
      [228, 227],
      FOLIOS,
    );
    expect(repetida.lineErrors).toEqual({
      1: { _form: "La factura F-00096 aparece más de una vez en el cobro." },
    });
    const saldo = parseCobroError(
      http400({ cobro_detalles: ["Importe 5.00 excede saldo 1.00 de la CxC 228."] }),
      [228, 227],
      FOLIOS,
    );
    expect(saldo.lineErrors[0]._form).toBe("Importe 5.00 excede saldo 1.00 de la factura F-00097.");
  });
});

test.describe("moneda por id", () => {
  test("una línea en otra moneda con el mismo código se rechaza al aplicar", () => {
    const values = {
      ...createEmptyCobroForm(),
      cliente: 16,
      cuenta_bancaria: 3,
      moneda: "MXN",
      moneda_id: 1,
      cobro_detalles: [line(228, 9, "MXN")],
    };
    const parsed = CobroFormSchema.safeParse(values);
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]).toMatchObject({
      path: ["cobro_detalles", 0, "_form"],
      message: "La factura y la cuenta bancaria están en monedas distintas (ambas MXN)",
    });
    expect(
      CobroFormSchema.safeParse({ ...values, cobro_detalles: [line(228, 1, "MXN")] }).success,
    ).toBe(true);
  });

  test("el borrador sin facturas solo pide cliente y cuenta", () => {
    const draft = { ...createEmptyCobroForm(), cliente: 16, cuenta_bancaria: 3, moneda: "MXN", moneda_id: 1 };
    expect(CobroDraftFormSchema.safeParse(draft).success).toBe(true);
    expect(CobroFormSchema.safeParse(draft).success).toBe(false);
  });

  test("el Paso 1 fija la moneda con la primera CxC elegida", () => {
    const first = cxc(228, 1, "MXN");
    expect(getCobroStepCxcBlockReason(cxc(227, 1, "MXN"), first)).toBeNull();
    expect(getCobroStepCxcBlockReason(cxc(300, 9, "MXN"), first)).toContain("regístrala en otro cobro");
    expect(getCobroStepCxcBlockReason(cxc(300, 2, "USD"), first)).toBe(
      "Está en USD y el cobro ya quedó en MXN: regístrala en otro cobro.",
    );
    expect(getCobroStepCxcBlockReason(cxc(300, 2, "USD"), null)).toBeNull();
    // Sin moneda (factura de otra empresa): nunca se elige, ni como primera.
    expect(getCobroStepCxcBlockReason({ ...cxc(400, 1, ""), moneda_id: null }, null)).toContain(
      "no tiene moneda",
    );
    // Candado sin código: no se nombra la moneda de la fila.
    expect(getCobroStepCxcBlockReason(cxc(300, 2, "USD"), { moneda_id: 1, moneda_codigo: "" })).toBe(
      "Está en otra moneda que el cobro: regístrala en otro cobro.",
    );
  });
});
