import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import type {
  PurchaseOrder,
  PurchaseOrderReceipt,
} from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import {
  SupplierInvoiceEditFormSchema,
  SupplierInvoiceFormSchema,
  motivoBloqueoRegistro,
  type SupplierInvoiceEditFormValues,
  type SupplierInvoiceFormValues,
} from "@/src/features/supplier-invoices/schemas/supplier-invoice.schema";
import {
  buildSupplierInvoicePayload,
  buildSupplierInvoiceUpdatePayload,
} from "@/src/features/supplier-invoices/utils/buildSupplierInvoicePayload";
import { parseSupplierInvoiceError } from "@/src/features/supplier-invoices/utils/parseSupplierInvoiceError";
import { supplierInvoiceFormFromDocumento } from "@/src/features/supplier-invoices/utils/supplierInvoiceDocument";
import { tipoCambioLabel } from "@/src/utils/tipoCambioLabel";

/** EC-1136: `tipo_cambio` de la factura de proveedor (nucleo-erp#1854). */

const oc = (moneda_codigo: string, tipo_cambio: string | null) =>
  ({
    id: 501,
    folio: "OC-00501",
    proveedor: 9,
    proveedor_nombre: "TEXTILES DEL NORTE",
    moneda: 7,
    moneda_codigo,
    tipo_cambio,
    sucursal: 3,
    sucursal_nombre: "Matriz",
    porcentaje_iva: "16.00",
  }) as unknown as PurchaseOrder;

const recepcion = { id: 901, folio: "RC-901" } as unknown as PurchaseOrderReceipt;

const alta = (moneda: string, tipo_cambio?: string): SupplierInvoiceFormValues => ({
  ...supplierInvoiceFormFromDocumento(oc(moneda, moneda === "MXN" ? null : "18.250000"), recepcion),
  ...(tipo_cambio === undefined ? {} : { tipo_cambio }),
  factura_proveedor_detalles: [
    {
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
      descuento: "",
    },
  ],
});

const payload = (values: SupplierInvoiceFormValues) =>
  buildSupplierInvoicePayload(SupplierInvoiceFormSchema.parse(values));

const tipoCambioIssue = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) =>
  result.error?.issues.find((issue) => issue.path.join(".") === "tipo_cambio")?.message;

test.describe("alta", () => {
  test("el campo nace vacío aunque la OC tenga tasa, y vacío no se envía", () => {
    expect(alta("USD").tipo_cambio).toBe("");
    expect(payload(alta("USD"))).not.toHaveProperty("tipo_cambio");
    expect(payload(alta("USD", "  "))).not.toHaveProperty("tipo_cambio");
  });

  test("en USD viaja lo capturado, en forma canónica", () => {
    expect(payload(alta("USD", "18.123456")).tipo_cambio).toBe("18.123456");
    expect(payload(alta("USD", "18.")).tipo_cambio).toBe("18");
    expect(payload(alta("USD", ".5")).tipo_cambio).toBe("0.5");
  });

  test("en MXN nunca se envía ni se valida", () => {
    expect(payload(alta("MXN"))).not.toHaveProperty("tipo_cambio");
    expect(payload(alta("MXN", "18.25"))).not.toHaveProperty("tipo_cambio");
    expect(payload(alta("MXN", "0"))).not.toHaveProperty("tipo_cambio");
  });

  test("un valor capturado inválido se marca en su campo", () => {
    for (const valor of ["0", "18.1234567", "1234567890123"]) {
      expect(tipoCambioIssue(SupplierInvoiceFormSchema.safeParse(alta("USD", valor)))).toContain(
        "Tipo de cambio inválido",
      );
    }
    expect(tipoCambioIssue(SupplierInvoiceFormSchema.safeParse(alta("USD", "123456789012.123456")))).toBeUndefined();
  });
});

test.describe("edición del borrador", () => {
  const edicion = (
    tipo_cambio: string,
    overrides: Partial<SupplierInvoiceEditFormValues> = {},
  ): SupplierInvoiceEditFormValues => ({
    folio: "A-1",
    fecha_vencimiento: "2026-12-31",
    observaciones: "",
    tipo_cambio,
    moneda_codigo: "USD",
    tipo_cambio_guardado: null,
    estatus_objetivo: "Borrador",
    ...overrides,
  });
  const patch = (values: SupplierInvoiceEditFormValues, tipo_cambio: string | null) =>
    buildSupplierInvoiceUpdatePayload(
      SupplierInvoiceEditFormSchema.parse({ ...values, tipo_cambio_guardado: tipo_cambio }),
    );

  test("sin cambio no viaja, aunque se escriba con otros ceros", () => {
    expect(patch(edicion("18.25"), "18.250000")).not.toHaveProperty("tipo_cambio");
    expect(patch(edicion("18.2500"), "18.250000")).not.toHaveProperty("tipo_cambio");
    expect(patch(edicion(""), null)).not.toHaveProperty("tipo_cambio");
  });

  test("con cambio viaja el valor; también al registrar", () => {
    expect(patch(edicion("19.1"), "18.250000").tipo_cambio).toBe("19.1");
    expect(patch(edicion("19.1"), null).tipo_cambio).toBe("19.1");
    expect(patch(edicion("19.1", { estatus_objetivo: "Registrada" }), "18.250000")).toMatchObject({
      tipo_cambio: "19.1",
      estatus: "Registrada",
    });
  });

  test("borrado viaja como null", () => {
    expect(patch(edicion(""), "18.250000").tipo_cambio).toBeNull();
  });

  test("compara contra lo guardado hoy, no contra lo que había al abrir", () => {
    // Abrió con 18.25 y el servidor ya tiene 19.10 (respuesta perdida u otro usuario).
    expect(patch(edicion("18.25", { estatus_objetivo: "Registrada" }), "19.100000").tipo_cambio).toBe("18.25");
    // Abrió sin tipo de cambio y hoy tiene uno: el campo vacío lo borra.
    expect(patch(edicion(""), "19.100000").tipo_cambio).toBeNull();
    expect(patch(edicion("19.1"), "19.100000")).not.toHaveProperty("tipo_cambio");
  });

  test("en MXN no viaja", () => {
    expect(patch(edicion("", { moneda_codigo: "MXN" }), null)).not.toHaveProperty("tipo_cambio");
  });

  test("un valor inválido se marca en su campo", () => {
    expect(tipoCambioIssue(SupplierInvoiceEditFormSchema.safeParse(edicion("0")))).toContain("Tipo de cambio inválido");
  });

  test("registrar sin uno guardado exige capturarlo; guardar el borrador no", () => {
    const issue = (overrides: Partial<SupplierInvoiceEditFormValues>, tipo_cambio = "") =>
      tipoCambioIssue(
        SupplierInvoiceEditFormSchema.safeParse(edicion(tipo_cambio, { estatus_objetivo: "Registrada", ...overrides })),
      );
    expect(issue({})).toContain("Captura el tipo de cambio para registrar");
    expect(issue({ estatus_objetivo: "Borrador" })).toBeUndefined();
    expect(issue({}, "18.25")).toBeUndefined();
    expect(issue({ tipo_cambio_guardado: "18.250000" })).toBeUndefined();
    expect(issue({ moneda_codigo: "MXN" })).toBeUndefined();
  });

  test("la acción de fila se bloquea sin tipo de cambio guardado", () => {
    const bloqueo = (guardados: { moneda_codigo?: string | null; tipo_cambio?: string | null }, fecha = "2026-12-31") =>
      motivoBloqueoRegistro({
        folio: "A-1",
        fecha_vencimiento: fecha || null,
        observaciones: null,
        total: "100.00",
        num_partidas: 1,
        ...guardados,
      })?.tipo;
    expect(bloqueo({ moneda_codigo: "USD", tipo_cambio: null })).toBe("sin_tipo_cambio");
    expect(bloqueo({ moneda_codigo: "USD", tipo_cambio: null }, "")).toBe("sin_vencimiento");
    expect(bloqueo({ moneda_codigo: "USD", tipo_cambio: "18.250000" })).toBeUndefined();
    expect(bloqueo({ moneda_codigo: "MXN", tipo_cambio: null })).toBeUndefined();
    // El alta no los pasa: ahí lo resuelve el backend.
    expect(bloqueo({})).toBeUndefined();
  });
});

test("el 400 del backend va bajo el campo, tal cual", () => {
  const message = "La factura está en USD: captura su tipo de cambio (pesos por USD).";
  const config = { headers: new AxiosHeaders() };
  const response = {
    status: 400,
    statusText: "",
    headers: {},
    config,
    data: { tipo_cambio: [message] },
  } as AxiosResponse;
  const parsed = parseSupplierInvoiceError(
    new AxiosError("Request failed", "ERR_BAD_REQUEST", config, undefined, response),
  );
  expect(parsed.fieldErrors).toEqual({ tipo_cambio: message });
  expect(parsed.formError).toBeUndefined();
});

test("etiqueta del tipo de cambio en los detalles", () => {
  expect(tipoCambioLabel("USD", "18.250000")).toBe("18.25 MXN por USD");
  expect(tipoCambioLabel("USD", null)).toBe("Sin capturar");
  expect(tipoCambioLabel("MXN", null)).toBeNull();
  expect(tipoCambioLabel(null, null)).toBeNull();
});
