import { expect, test } from "@playwright/test";
import type {
  PurchaseOrder,
  PurchaseOrderReceipt,
} from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import {
  SupplierInvoiceFormSchema,
  type SupplierInvoiceFormValues,
  type SupplierInvoiceLineFormValues,
} from "@/src/features/supplier-invoices/schemas/supplier-invoice.schema";
import { buildSupplierInvoicePayload } from "@/src/features/supplier-invoices/utils/buildSupplierInvoicePayload";
import {
  EMPTY_SUPPLIER_INVOICE_DOCUMENTO,
  canContinueFromDocumentStep,
  supplierInvoiceFormFromDocumento,
  withOc,
  withRecepcion,
} from "@/src/features/supplier-invoices/utils/supplierInvoiceDocument";

/**
 * EC-1012: asistente de alta de factura de proveedor (Paso 1 "Documento": OC y
 * recepción; Paso 2 "Partidas"), y el esquema y el payload del alta, que no
 * tenían pruebas.
 */

const oc = (overrides: Partial<PurchaseOrder> = {}): PurchaseOrder =>
  ({
    id: 501,
    folio: "OC-00501",
    proveedor: 9,
    proveedor_nombre: "TEXTILES DEL NORTE",
    moneda: 1,
    moneda_codigo: "MXN",
    sucursal: 3,
    sucursal_nombre: "Matriz",
    porcentaje_iva: "16.00",
    ...overrides,
  }) as unknown as PurchaseOrder;

const recepcion = (id = 901): PurchaseOrderReceipt =>
  ({ id, folio: `RC-${id}` }) as unknown as PurchaseOrderReceipt;

const line = (overrides: Partial<SupplierInvoiceLineFormValues> = {}): SupplierInvoiceLineFormValues => ({
  recepcion_detalle: 11,
  oc_detalle: 21,
  producto: 31,
  producto_nombre: "PLAYERA",
  cantidad_recibida: "10.0000",
  cantidad_facturada_previa: "0",
  precio_oc_oculto: false,
  cantidad: "2",
  precio_unitario: "100.00",
  descuento_manual_requerido: false,
  descuento: "10",
  ...overrides,
});

const values = (overrides: Partial<SupplierInvoiceFormValues> = {}): SupplierInvoiceFormValues => ({
  ...supplierInvoiceFormFromDocumento(oc(), recepcion()),
  folio: "a-77",
  factura_proveedor_detalles: [line()],
  ...overrides,
});

const issuePaths = (data: SupplierInvoiceFormValues) => {
  const parsed = SupplierInvoiceFormSchema.safeParse(data);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join("."));
};

test.describe("Paso 1: documento", () => {
  test("avanza solo con la OC y su recepción", () => {
    expect(canContinueFromDocumentStep(EMPTY_SUPPLIER_INVOICE_DOCUMENTO)).toBe(false);
    const conOc = withOc(EMPTY_SUPPLIER_INVOICE_DOCUMENTO, oc());
    expect(canContinueFromDocumentStep(conOc)).toBe(false);
    expect(canContinueFromDocumentStep(withRecepcion(conOc, recepcion()))).toBe(true);
  });

  test("cambiar la OC vacía la recepción; re-confirmar la misma no", () => {
    const completo = withRecepcion(withOc(EMPTY_SUPPLIER_INVOICE_DOCUMENTO, oc()), recepcion());
    expect(withOc(completo, oc())).toBe(completo);
    expect(withOc(completo, oc({ id: 502 }))).toEqual({ oc: oc({ id: 502 }), recepcion: null });
    expect(withRecepcion(completo, recepcion(902)).recepcion?.id).toBe(902);
  });

  test("el Paso 2 se siembra con lo derivado de la OC y sin partidas", () => {
    expect(supplierInvoiceFormFromDocumento(oc(), recepcion())).toMatchObject({
      oc: 501,
      oc_folio: "OC-00501",
      recepcion: 901,
      recepcion_folio: "RC-901",
      proveedor: 9,
      moneda: 1,
      sucursal: 3,
      tasa_iva: "16.00",
      folio: "",
      estatus_objetivo: "Borrador",
      factura_proveedor_detalles: [],
    });
  });

  test("la tasa solo se siembra si la OC la trae mayor a cero", () => {
    expect(supplierInvoiceFormFromDocumento(oc({ porcentaje_iva: "0.00" }), recepcion()).tasa_iva).toBe("");
    expect(
      supplierInvoiceFormFromDocumento(oc({ porcentaje_iva: undefined }), recepcion()).tasa_iva,
    ).toBe("");
  });
});

test.describe("esquema del alta", () => {
  test("un borrador válido no tiene errores", () => {
    expect(issuePaths(values())).toEqual([]);
  });

  test("sin partidas no se guarda", () => {
    expect(issuePaths(values({ factura_proveedor_detalles: [] }))).toContain(
      "factura_proveedor_detalles",
    );
  });

  test("el vencimiento es requerido solo para registrar", () => {
    expect(issuePaths(values({ fecha_vencimiento: "" }))).toEqual([]);
    expect(issuePaths(values({ fecha_vencimiento: "", estatus_objetivo: "Registrada" }))).toContain(
      "fecha_vencimiento",
    );
  });

  test("la cantidad no supera lo recibido menos lo ya facturado", () => {
    const paths = issuePaths(
      values({ factura_proveedor_detalles: [line({ cantidad: "9", cantidad_facturada_previa: "2.0000" })] }),
    );
    expect(paths).toContain("factura_proveedor_detalles.0.cantidad");
  });

  test("una partida de recepción no se factura dos veces", () => {
    expect(issuePaths(values({ factura_proveedor_detalles: [line(), line()] }))).toContain(
      "factura_proveedor_detalles",
    );
  });
});

test.describe("payload del alta", () => {
  test("importes derivados de las partidas y campos del contrato", () => {
    const parsed = SupplierInvoiceFormSchema.parse(values({ fecha_vencimiento: "2026-12-31" }));
    expect(buildSupplierInvoicePayload(parsed)).toEqual({
      sucursal: 3,
      proveedor: 9,
      oc: 501,
      recepcion: 901,
      moneda: 1,
      fecha_vencimiento: "2026-12-31",
      folio: "A-77",
      // Cabecera: subtotal BRUTO y el descuento aparte (`calcularTotales`).
      subtotal: "200.00",
      descuento: "10.00",
      impuestos: "30.40",
      total: "220.40",
      estatus: "Borrador",
      observaciones: null,
      factura_proveedor_detalles: [
        {
          oc_detalle: 21,
          recepcion_detalle: 11,
          producto: 31,
          cantidad: "2.00",
          precio_unitario: "100.00",
          descuento: "10.00",
          impuesto: "30.40",
          // BRUTO (cantidad × precio), como lo valida el backend.
          subtotal: "200.00",
          total: "220.40",
        },
      ],
    });
  });

  /**
   * La regla del backend (nucleo-erp #385, `completar_linea` y
   * `encabezado_cuadra`): por renglón `total = subtotal − descuento + impuesto`,
   * y la cabecera es la suma de los renglones, campo por campo.
   */
  const cumpleRegla385 = (payload: ReturnType<typeof buildSupplierInvoicePayload>) => {
    const cents = (value: string) => Math.round(Number(value) * 100);
    for (const l of payload.factura_proveedor_detalles) {
      expect(cents(l.total)).toBe(cents(l.subtotal) - cents(l.descuento) + cents(l.impuesto));
    }
    const suma = (campo: "subtotal" | "descuento" | "impuesto" | "total") =>
      payload.factura_proveedor_detalles.reduce((acc, l) => acc + cents(l[campo]), 0);
    expect(cents(payload.subtotal)).toBe(suma("subtotal"));
    expect(cents(payload.descuento)).toBe(suma("descuento"));
    expect(cents(payload.impuestos)).toBe(suma("impuesto"));
    expect(cents(payload.total)).toBe(suma("total"));
  };

  test("con descuento capturado en la partida cumple la regla del backend", () => {
    const parsed = SupplierInvoiceFormSchema.parse(
      values({
        factura_proveedor_detalles: [
          line(),
          line({ recepcion_detalle: 12, cantidad: "1", precio_unitario: "0.10", descuento: "" }),
        ],
      }),
    );
    const payload = buildSupplierInvoicePayload(parsed);
    cumpleRegla385(payload);
    expect(payload.factura_proveedor_detalles[0]).toMatchObject({
      subtotal: "200.00",
      descuento: "10.00",
      impuesto: "30.40",
      total: "220.40",
    });
    expect(payload).toMatchObject({ subtotal: "200.10", descuento: "10.00", total: "220.52" });
  });

  test("con el descuento de la OC (captura manual) cumple la regla del backend", () => {
    const parsed = SupplierInvoiceFormSchema.parse(
      values({
        factura_proveedor_detalles: [
          line({
            descuento_manual_requerido: true,
            cantidad: "3",
            precio_unitario: "33.33",
            descuento: "9.99",
          }),
        ],
      }),
    );
    const payload = buildSupplierInvoicePayload(parsed);
    cumpleRegla385(payload);
    // 3 × 33.33 = 99.99 bruto; base 90.00; IVA 14.40.
    expect(payload.factura_proveedor_detalles[0]).toMatchObject({
      subtotal: "99.99",
      descuento: "9.99",
      impuesto: "14.40",
      total: "104.40",
    });
  });

  test("sin descuento, subtotal bruto y neto coinciden", () => {
    const parsed = SupplierInvoiceFormSchema.parse(
      values({ factura_proveedor_detalles: [line({ descuento: "0" })] }),
    );
    const payload = buildSupplierInvoicePayload(parsed);
    cumpleRegla385(payload);
    expect(payload.factura_proveedor_detalles[0]).toMatchObject({ subtotal: "200.00", total: "232.00" });
  });
});
