import { expect, test } from "@playwright/test";
import {
  FALTANTE_AUTORIZAR_LABEL,
  confirmBlockedReason,
  faltanteAutorizarLabels,
  pendingAuthorizationItems,
} from "@/src/features/purchase-orders/constants/purchaseOrderFaltantes";
import type { FaltanteAutorizar } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";

/** `faltantes_autorizar` de la OC (EC-1137, nucleo-erp#1882): aviso y "Confirmar" deshabilitado. */

const TODOS: FaltanteAutorizar[] = ["renglones", "proveedor", "precio", "almacen", "tipo_cambio"];

test("cada valor del backend tiene su etiqueta", () => {
  expect(Object.keys(FALTANTE_AUTORIZAR_LABEL).sort()).toEqual([...TODOS].sort());
  expect(faltanteAutorizarLabels(TODOS)).toEqual([
    "productos",
    "proveedor",
    "precio de cada producto",
    "almacén destino",
    "tipo de cambio",
  ]);
});

test("conserva el orden del backend", () => {
  expect(faltanteAutorizarLabels(["almacen", "precio"])).toEqual(["almacén destino", "precio de cada producto"]);
});

test("un valor desconocido sale con su nombre, no se oculta", () => {
  const conNuevo = ["almacen", "nuevo_requisito"] as unknown as FaltanteAutorizar[];
  expect(faltanteAutorizarLabels(conNuevo)).toEqual(["almacén destino", "nuevo_requisito"]);
  expect(confirmBlockedReason(conNuevo)).toBe("Falta almacén destino y nuevo_requisito.");
});

test("con faltantes, Confirmar se deshabilita con el motivo", () => {
  expect(confirmBlockedReason(["almacen"])).toBe("Falta almacén destino.");
  expect(confirmBlockedReason(["precio", "almacen"])).toBe("Falta precio de cada producto y almacén destino.");
  expect(confirmBlockedReason(["proveedor", "almacen", "tipo_cambio"])).toBe(
    "Falta proveedor, almacén destino y tipo de cambio.",
  );
});

test("[] (lista para confirmarse) no bloquea", () => {
  expect(pendingAuthorizationItems([])).toEqual([]);
  expect(confirmBlockedReason([])).toBeUndefined();
});

test("null (su estatus ya no se confirma) no bloquea ni avisa", () => {
  expect(pendingAuthorizationItems(null)).toEqual([]);
  expect(faltanteAutorizarLabels(null)).toEqual([]);
  expect(confirmBlockedReason(null)).toBeUndefined();
});

test("sin el campo (undefined) se conserva el comportamiento de siempre", () => {
  expect(pendingAuthorizationItems(undefined)).toEqual([]);
  expect(faltanteAutorizarLabels(undefined)).toEqual([]);
  expect(confirmBlockedReason(undefined)).toBeUndefined();
});
