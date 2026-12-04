import { expect, test } from "@playwright/test";
import {
  getSucursalLockReason,
  sucursalLockFrom,
} from "@/src/features/branches/utils/sucursalLock";
import { getPaymentCxpBlockReason } from "@/src/features/payments/utils/paymentWizard";
import {
  cobroDraftSucursalLock,
  cobroLinesSucursalLock,
  getCobroDraftCxcBlockReason,
  getCobroStepCxcBlockReason,
} from "@/src/features/collections/utils/cobroWizard";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";

/**
 * EC-1033: candado de sucursal de los asistentes de Pagos y Cobros. Un pago o
 * un cobro es de UNA sucursal (EC-874); con `sucursal_id` en CxP/CxC
 * (nucleo-erp#1634) la primera elegida —o la del borrador— la fija.
 */

const MATRIZ = { sucursal_id: 61, sucursal_nombre: "Matriz" };
const NORTE = { sucursal_id: 62, sucursal_nombre: "Norte" };

test.describe("candado compartido", () => {
  test("sin elección no hay candado; con ella, la sucursal de la primera", () => {
    expect(sucursalLockFrom(undefined)).toBeNull();
    expect(sucursalLockFrom(MATRIZ)).toEqual({ id: 61, nombre: "Matriz" });
    // Una sin sucursal (factura de otra empresa) no fija nada: el backend la ignora.
    expect(sucursalLockFrom({ sucursal_id: null, sucursal_nombre: null })).toBeNull();
  });

  test("la misma sucursal pasa; otra se bloquea con su motivo", () => {
    const lock = sucursalLockFrom(MATRIZ);
    expect(getSucursalLockReason(MATRIZ, lock, "pago")).toBeNull();
    expect(getSucursalLockReason(NORTE, lock, "pago")).toBe(
      "Es de la sucursal Norte y el pago ya quedó en Matriz: regístrala en otro pago.",
    );
    expect(getSucursalLockReason({ sucursal_id: 62, sucursal_nombre: null }, lock, "cobro")).toBe(
      "Es de otra sucursal y el cobro ya quedó en Matriz: regístrala en otro cobro.",
    );
    expect(getSucursalLockReason(NORTE, { id: 61, nombre: null }, "cobro")).toBe(
      "Es de otra sucursal que el cobro: regístrala en otro cobro.",
    );
  });

  test("sin candado o sin sucursal en la fila, nada se bloquea", () => {
    expect(getSucursalLockReason(NORTE, null, "pago")).toBeNull();
    expect(getSucursalLockReason({ sucursal_id: null }, { id: 61, nombre: "Matriz" }, "pago")).toBeNull();
  });
});

test.describe("Pagos, Paso 1", () => {
  const cxp = (sucursal: typeof MATRIZ) => ({ moneda_id: 1, moneda_codigo: "MXN", ...sucursal });

  test("la primera CxP elegida fija la sucursal", () => {
    const lock = sucursalLockFrom(cxp(MATRIZ));
    expect(getPaymentCxpBlockReason(cxp(MATRIZ), 1, "MXN", lock)).toBeNull();
    expect(getPaymentCxpBlockReason(cxp(NORTE), 1, "MXN", lock)).toBe(
      "Es de la sucursal Norte y el pago ya quedó en Matriz: regístrala en otro pago.",
    );
  });

  test("al quitar la elección se libera el candado", () => {
    expect(getPaymentCxpBlockReason(cxp(NORTE), undefined, null, sucursalLockFrom(undefined))).toBeNull();
  });

  test("la moneda se revisa antes que la sucursal", () => {
    expect(
      getPaymentCxpBlockReason({ ...cxp(NORTE), moneda_id: 7, moneda_codigo: "USD" }, 1, "MXN", sucursalLockFrom(MATRIZ)),
    ).toBe("Está en USD y el pago ya quedó en MXN: regístrala en otro pago.");
  });
});

test.describe("Cobros", () => {
  const cxc = (sucursal: typeof MATRIZ) =>
    ({
      id: 1,
      factura_folio: "F-1",
      moneda_id: 1,
      moneda_codigo: "MXN",
      estatus: "Pendiente",
      factura_cfdi_cancelado: false,
      factura_cfdi_cancelacion_solicitada: false,
      factura_cfdi_pendiente: false,
      motivo_no_cobrable: null,
      ...sucursal,
    }) as CuentaPorCobrar;

  test("Paso 1: la primera CxC elegida fija la sucursal; sin elección, no", () => {
    expect(getCobroStepCxcBlockReason(cxc(MATRIZ), cxc(MATRIZ))).toBeNull();
    expect(getCobroStepCxcBlockReason(cxc(NORTE), cxc(MATRIZ))).toBe(
      "Es de la sucursal Norte y el cobro ya quedó en Matriz: regístrala en otro cobro.",
    );
    expect(getCobroStepCxcBlockReason(cxc(NORTE), null)).toBeNull();
  });

  test("borrador: el candado es `cobro.sucursal`", () => {
    const lock = cobroDraftSucursalLock({ sucursal: 61, sucursal_nombre: "Matriz" });
    expect(lock).toEqual({ id: 61, nombre: "Matriz" });
    expect(getCobroDraftCxcBlockReason(cxc(MATRIZ), lock)).toBeNull();
    expect(getCobroDraftCxcBlockReason(cxc(NORTE), lock)).toBe(
      "Es de la sucursal Norte y el cobro ya quedó en Matriz: regístrala en otro cobro.",
    );
  });

  test("borrador sin sucursal: sin candado (el 400 sigue de red)", () => {
    const lock = cobroDraftSucursalLock({ sucursal: null, sucursal_nombre: null });
    expect(lock).toBeNull();
    expect(getCobroDraftCxcBlockReason(cxc(NORTE), lock)).toBeNull();
  });

  test("borrador: el candado sale de las líneas actuales, no de la apertura", () => {
    const guardada = cobroDraftSucursalLock({ sucursal: 61, sucursal_nombre: "Matriz" });
    const fresh = new Map([
      [1, MATRIZ],
      [2, NORTE],
    ]);
    // Sin líneas (se quitaron todas): sin candado, aunque se guardó en Matriz.
    expect(cobroLinesSucursalLock([], fresh, guardada)).toBeNull();
    expect(getCobroDraftCxcBlockReason(cxc(NORTE), cobroLinesSucursalLock([], fresh, guardada))).toBeNull();
    // Con líneas de Norte: Matriz queda deshabilitada.
    const norte = cobroLinesSucursalLock([2], fresh, guardada);
    expect(norte).toEqual({ id: 62, nombre: "Norte" });
    expect(getCobroDraftCxcBlockReason(cxc(MATRIZ), norte)).toBe(
      "Es de la sucursal Matriz y el cobro ya quedó en Norte: regístrala en otro cobro.",
    );
  });

  test("borrador sin sucursal con una línea de Norte: la siguiente apertura queda en Norte", () => {
    const lock = cobroLinesSucursalLock([2], new Map([[2, NORTE]]), cobroDraftSucursalLock({ sucursal: null, sucursal_nombre: null }));
    expect(lock).toEqual({ id: 62, nombre: "Norte" });
    expect(getCobroDraftCxcBlockReason(cxc(MATRIZ), lock)).not.toBeNull();
  });

  test("borrador: mientras no llegan las CxC de sus líneas, vale la sucursal guardada", () => {
    const guardada = cobroDraftSucursalLock({ sucursal: 61, sucursal_nombre: "Matriz" });
    expect(cobroLinesSucursalLock([1], new Map(), guardada)).toEqual(guardada);
  });

  test("borrador: el CFDI cancelado va antes que la sucursal", () => {
    const lock = cobroDraftSucursalLock({ sucursal: 61, sucursal_nombre: "Matriz" });
    const cancelada = { ...cxc(NORTE), factura_cfdi_cancelado: true, motivo_no_cobrable: "CFDI_CANCELADO" } as CuentaPorCobrar;
    expect(getCobroDraftCxcBlockReason(cancelada, lock)).not.toContain("sucursal");
  });
});
