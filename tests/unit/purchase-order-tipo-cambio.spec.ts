import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { createPurchaseOrderEncabezadosSchema } from "@/src/features/purchase-orders/schemas/purchase-order-onboarding.schema";
import { createPurchaseOrderEditSchema } from "@/src/features/purchase-orders/schemas/purchase-order-edit.schema";
import { buildPurchaseOrderUpdateBody } from "@/src/features/purchase-orders/utils/buildPurchaseOrderUpdateBody";
import { readPurchaseOrderHeaderErrors } from "@/src/features/purchase-orders/utils/purchaseOrderHeaderErrors";
import { getTipoCambioError, requiresTipoCambio } from "@/src/utils/tipoCambio";
import {
  purchaseOrderRequiresTipoCambio,
  purchaseOrderTipoCambioLabel,
} from "@/src/features/purchase-orders/utils/purchaseOrderTipoCambio";

/**
 * Tipo de cambio de la OC (EC-1091, #809 en el backend): obligatorio solo
 * fuera de MXN, con el tope de `OrdenCompra.tipo_cambio` (6 enteros, 6
 * decimales), y fuera del body en MXN.
 */

const MXN = 1;
const USD = 2;
/** Moneda con `codigo_iso` vacío en el catálogo. */
const VACIA = 3;
const codigos: Record<number, string> = { [MXN]: "MXN", [USD]: "USD", [VACIA]: "" };
const resolve = (id: number) => codigos[id] ?? null;

const encabezados = (moneda: number, tipo_cambio: string) => ({
  orden_compra: {
    sucursal: 1,
    almacen: 3,
    proveedor: 8,
    moneda,
    fecha_vencimiento: "",
    referencia: "",
    observaciones: "",
    tipo_compra: "MP" as const,
    pedidos: [],
    tipo_cambio,
  },
});

const altaSchema = createPurchaseOrderEncabezadosSchema(resolve);

const edicion = (moneda: number, tipo_cambio: string) => ({
  sucursal: 1,
  almacen: 3,
  proveedor: 8,
  moneda,
  fecha_vencimiento: "",
  referencia: "",
  observaciones: "",
  tipo_compra: "MP" as const,
  pedidos: [],
  tipo_cambio,
});

const edicionSchema = createPurchaseOrderEditSchema("2026-12-01", "", resolve);

const issuePaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.success ? [] : (result.error?.issues ?? []).map((issue) => issue.path.join("."));

test.describe("alta (anidado bajo orden_compra)", () => {
  test("en MXN no se pide y no viaja aunque se haya capturado", () => {
    const vacio = altaSchema.safeParse(encabezados(MXN, ""));
    const capturado = altaSchema.safeParse(encabezados(MXN, "18.5"));
    expect(vacio.success && "tipo_cambio" in vacio.data.orden_compra).toBe(false);
    expect(capturado.success && "tipo_cambio" in capturado.data.orden_compra).toBe(false);
    expect(vacio.success && capturado.success).toBe(true);
  });

  test("fuera de MXN es obligatorio, bajo su campo", () => {
    const result = altaSchema.safeParse(encabezados(USD, ""));
    expect(issuePaths(result)).toEqual(["orden_compra.tipo_cambio"]);
    expect(result.success ? null : result.error.issues[0].message).toBe(
      "Indica el tipo de cambio (MXN por USD)",
    );
  });

  test("fuera de MXN viaja normalizado", () => {
    const result = altaSchema.safeParse(encabezados(USD, "18.5"));
    expect(result.success && result.data.orden_compra.tipo_cambio).toBe("18.5");
    const sinCero = altaSchema.safeParse(encabezados(USD, ".5"));
    expect(sinCero.success && sinCero.data.orden_compra.tipo_cambio).toBe("0.5");
  });

  test("tope de la columna: 6 enteros y 6 decimales, mayor a 0", () => {
    expect(altaSchema.safeParse(encabezados(USD, "999999.999999")).success).toBe(true);
    expect(issuePaths(altaSchema.safeParse(encabezados(USD, "1000000")))).toEqual(["orden_compra.tipo_cambio"]);
    expect(issuePaths(altaSchema.safeParse(encabezados(USD, "18.1234567")))).toEqual(["orden_compra.tipo_cambio"]);
    expect(issuePaths(altaSchema.safeParse(encabezados(USD, "0")))).toEqual(["orden_compra.tipo_cambio"]);
  });

  test("moneda aún sin resolver: no se pide", () => {
    expect(altaSchema.safeParse(encabezados(99, "")).success).toBe(true);
  });
});

test.describe("edición (plano)", () => {
  test("orden en otra moneda sin tipo de cambio guardado: no deja continuar", () => {
    // `tipo_cambio: null` del detalle se siembra como "".
    expect(issuePaths(edicionSchema.safeParse(edicion(USD, "")))).toEqual(["tipo_cambio"]);
  });

  test("el body del PUT lo lleva fuera de MXN y lo omite en MXN", () => {
    const detalles = [{ cantidad: 1, precio: "10.00", descripcion: "X", producto: 5 }];
    const usd = edicionSchema.safeParse(edicion(USD, "18.250000"));
    const mxn = edicionSchema.safeParse(edicion(MXN, "18.25"));
    if (!usd.success || !mxn.success) throw new Error("schema inválido");
    const loaded = { almacen: 3 };
    const bodyUsd = buildPurchaseOrderUpdateBody({ header: usd.data, loaded, isTipoCompraLocked: false, detalles });
    const bodyMxn = buildPurchaseOrderUpdateBody({ header: mxn.data, loaded, isTipoCompraLocked: false, detalles });
    expect(bodyUsd.tipo_cambio).toBe("18.250000");
    expect("tipo_cambio" in bodyMxn).toBe(false);
  });
});

test.describe("400 del backend", () => {
  const badRequest = (data: unknown) =>
    new AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, undefined, {
      status: 400,
      statusText: "",
      data,
      headers: {},
      config: { headers: new AxiosHeaders() },
    });

  test("el plano de `_aplicar_tipo_cambio` va bajo el campo", () => {
    const message = "La orden está en USD: captura el tipo de cambio (pesos por USD).";
    const { fieldErrors } = readPurchaseOrderHeaderErrors(badRequest({ tipo_cambio: message }), "x");
    expect(fieldErrors.tipo_cambio).toBe(message);
  });

  test("el anidado del serializer del alta va bajo el campo", () => {
    const message = "Asegúrese de que no haya más de 6 dígitos antes del punto decimal.";
    const { fieldErrors } = readPurchaseOrderHeaderErrors(
      badRequest({ orden_compra: { tipo_cambio: [message] } }),
      "x",
    );
    expect(fieldErrors.tipo_cambio).toBe(message);
  });
});

test.describe("regla compartida (cobros y facturas sin cambios)", () => {
  test("por defecto siguen valiendo 12 enteros, con el mismo mensaje", () => {
    expect(getTipoCambioError("123456789012.123456", "USD")).toBeNull();
    expect(getTipoCambioError("1234567890123", "USD")).toBe(
      "Tipo de cambio inválido: debe ser mayor a 0, con hasta 6 decimales",
    );
    expect(getTipoCambioError("", "USD")).toBe("Indica el tipo de cambio (MXN por USD)");
  });

  test("con tope de 6 enteros, el mensaje lo dice", () => {
    expect(getTipoCambioError("1000000", "USD", { maxIntegerDigits: 6 })).toBe(
      "Tipo de cambio inválido: debe ser mayor a 0, con hasta 6 enteros y 6 decimales",
    );
  });
});

test.describe("código de moneda vacío o null = MXN (regla del backend)", () => {
  test("el predicado de la OC difiere del compartido solo en el vacío", () => {
    for (const codigo of ["", "  ", null, undefined]) {
      expect(purchaseOrderRequiresTipoCambio(codigo)).toBe(false);
    }
    expect(purchaseOrderRequiresTipoCambio("MXN")).toBe(false);
    expect(purchaseOrderRequiresTipoCambio("usd")).toBe(true);
    // Cobros y facturas siguen igual: el vacío cuenta como otra moneda.
    expect(requiresTipoCambio("")).toBe(true);
  });

  test("alta: no se pide ni viaja con código vacío", () => {
    const result = altaSchema.safeParse(encabezados(VACIA, "18.5"));
    expect(result.success).toBe(true);
    expect(result.success && "tipo_cambio" in result.data.orden_compra).toBe(false);
  });

  test("edición: no se pide ni viaja con código vacío", () => {
    const result = edicionSchema.safeParse(edicion(VACIA, ""));
    expect(result.success).toBe(true);
    expect(result.success && "tipo_cambio" in result.data).toBe(false);
  });

  test("el detalle sigue la misma regla que el formulario", () => {
    for (const moneda_codigo of ["", "MXN"]) {
      expect(purchaseOrderTipoCambioLabel({ moneda_codigo, tipo_cambio: null })).toBeNull();
    }
    expect(purchaseOrderTipoCambioLabel({ moneda_codigo: "USD", tipo_cambio: null })).toBe("Sin capturar");
  });
});
