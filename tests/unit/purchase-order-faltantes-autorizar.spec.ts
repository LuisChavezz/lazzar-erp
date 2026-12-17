import { expect, test } from "@playwright/test";
import { QueryClient } from "@tanstack/react-query";
import {
  FALTANTE_AUTORIZAR_LABEL,
  confirmBlockedReason,
  faltanteAutorizarLabels,
  pendingAuthorizationItems,
  type PurchaseOrderFaltantesSource,
} from "@/src/features/purchase-orders/constants/purchaseOrderFaltantes";
import { PURCHASE_ORDER_STATUS } from "@/src/features/purchase-orders/constants/purchaseOrderStatus";
import { writePurchaseOrderUpdateResult } from "@/src/features/purchase-orders/utils/purchaseOrderStatusCache";
import type { FaltanteAutorizar } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";

/** `faltantes_autorizar` de la OC (EC-1137, nucleo-erp#1882): aviso y "Confirmar" deshabilitado. */

const TODOS: FaltanteAutorizar[] = ["renglones", "proveedor", "precio", "almacen", "tipo_cambio"];

/** Una OC Pendiente (se puede confirmar) con esos faltantes. */
const pendiente = (
  faltantes_autorizar: PurchaseOrderFaltantesSource["faltantes_autorizar"],
): PurchaseOrderFaltantesSource => ({ estatus: PURCHASE_ORDER_STATUS.PENDIENTE, faltantes_autorizar });

test("cada valor del backend tiene su etiqueta", () => {
  expect(Object.keys(FALTANTE_AUTORIZAR_LABEL).sort()).toEqual([...TODOS].sort());
  expect(faltanteAutorizarLabels(pendiente(TODOS))).toEqual([
    "productos",
    "proveedor",
    "precio en algún producto",
    "almacén destino",
    "tipo de cambio",
  ]);
});

test("conserva el orden del backend", () => {
  expect(faltanteAutorizarLabels(pendiente(["almacen", "precio"]))).toEqual([
    "almacén destino",
    "precio en algún producto",
  ]);
});

test("un valor desconocido sale con su nombre, no se oculta", () => {
  const conNuevo = pendiente(["almacen", "nuevo_requisito"] as unknown as FaltanteAutorizar[]);
  expect(faltanteAutorizarLabels(conNuevo)).toEqual(["almacén destino", "nuevo_requisito"]);
  expect(confirmBlockedReason(conNuevo)).toBe("Falta almacén destino y nuevo_requisito.");
});

test("un valor con nombre del prototipo (`constructor`) sale como texto, sin romper el formato", () => {
  const raro = pendiente(["constructor", "toString"] as unknown as FaltanteAutorizar[]);
  expect(faltanteAutorizarLabels(raro)).toEqual(["constructor", "toString"]);
  expect(confirmBlockedReason(raro)).toBe("Falta constructor y toString.");
});

test("con faltantes, Confirmar se deshabilita con el motivo", () => {
  expect(confirmBlockedReason(pendiente(["almacen"]))).toBe("Falta almacén destino.");
  expect(confirmBlockedReason(pendiente(["precio", "almacen"]))).toBe(
    "Falta precio en algún producto y almacén destino.",
  );
  expect(confirmBlockedReason(pendiente(["proveedor", "almacen", "tipo_cambio"]))).toBe(
    "Falta proveedor, almacén destino y tipo de cambio.",
  );
  // Borrador también se confirma.
  expect(
    confirmBlockedReason({ estatus: PURCHASE_ORDER_STATUS.BORRADOR, faltantes_autorizar: ["almacen"] }),
  ).toBe("Falta almacén destino.");
});

test("[] (lista para confirmarse) no bloquea", () => {
  expect(pendingAuthorizationItems(pendiente([]))).toEqual([]);
  expect(confirmBlockedReason(pendiente([]))).toBeUndefined();
});

test("null (su estatus ya no se confirma) no bloquea ni avisa", () => {
  expect(pendingAuthorizationItems(pendiente(null))).toEqual([]);
  expect(faltanteAutorizarLabels(pendiente(null))).toEqual([]);
  expect(confirmBlockedReason(pendiente(null))).toBeUndefined();
});

test("sin el campo (undefined) se conserva el comportamiento de siempre", () => {
  expect(pendingAuthorizationItems(pendiente(undefined))).toEqual([]);
  expect(faltanteAutorizarLabels(pendiente(undefined))).toEqual([]);
  expect(confirmBlockedReason(pendiente(undefined))).toBeUndefined();
});

test("una OC cancelada, autorizada o recibida con una lista vieja en caché no avisa ni bloquea", () => {
  for (const estatus of [
    PURCHASE_ORDER_STATUS.AUTORIZADA,
    PURCHASE_ORDER_STATUS.PARCIALMENTE_RECIBIDA,
    PURCHASE_ORDER_STATUS.RECIBIDA,
    PURCHASE_ORDER_STATUS.CANCELADA,
  ]) {
    const vieja = { estatus, faltantes_autorizar: ["almacen"] as FaltanteAutorizar[] };
    expect(pendingAuthorizationItems(vieja)).toEqual([]);
    expect(faltanteAutorizarLabels(vieja)).toEqual([]);
    expect(confirmBlockedReason(vieja)).toBeUndefined();
  }
});

test.describe("tras guardar una edición, estatus y faltantes del PUT van a la caché", () => {
  const LIST = ["purchase-orders", "list", { page: 1 }];
  const OTHER_LIST = ["purchase-orders", "list", { estatus: 2 }];
  const DETAIL = ["purchase-orders", 1345];
  const row = (values: Record<string, unknown> = {}) => ({
    id: 1345,
    estatus: 2,
    estatus_label: "Pendiente a confirmar",
    folio: null,
    gran_total: "0.00",
    faltantes_autorizar: ["precio", "almacen"],
    ...values,
  });

  const seeded = () => {
    const client = new QueryClient();
    client.setQueryData(LIST, { count: 2, results: [row(), { ...row(), id: 9 }] });
    client.setQueryData(OTHER_LIST, { count: 1, results: [row()] });
    client.setQueryData(DETAIL, { ...row(), detalles: [{ id: 1 }] });
    return client;
  };

  test("la OC completada queda sin faltantes en el listado y en el detalle, sin tocar importes", async () => {
    const client = seeded();
    // Forma del PUT: `orden_compra` (cabecera del listado + faltantes) y `detalle`.
    await writePurchaseOrderUpdateResult(client, {
      orden_compra: row({ faltantes_autorizar: [], gran_total: "999.00", referencia: "otra" }),
      detalle: [],
    });

    const list = client.getQueryData<{ results: Record<string, unknown>[] }>(LIST)!;
    expect(list.results[0]).toEqual(row({ faltantes_autorizar: [] }));
    expect(list.results[1]).toEqual({ ...row(), id: 9 });
    expect(client.getQueryData<{ results: unknown[] }>(OTHER_LIST)!.results[0]).toEqual(
      row({ faltantes_autorizar: [] }),
    );
    expect(client.getQueryData(DETAIL)).toEqual({ ...row({ faltantes_autorizar: [] }), detalles: [{ id: 1 }] });
    expect(confirmBlockedReason(client.getQueryData<PurchaseOrderFaltantesSource>(DETAIL)!)).toBeUndefined();
  });

  test("una autorizada que se edita regresa a Pendiente con sus faltantes", async () => {
    const client = new QueryClient();
    client.setQueryData(DETAIL, row({ estatus: 3, estatus_label: "Autorizada", faltantes_autorizar: null }));
    await writePurchaseOrderUpdateResult(client, {
      orden_compra: row({ faltantes_autorizar: ["almacen"] }),
    });
    expect(client.getQueryData(DETAIL)).toEqual(row({ faltantes_autorizar: ["almacen"] }));
  });

  test("una respuesta de otra forma no escribe nada ni lanza", async () => {
    const client = seeded();
    await writePurchaseOrderUpdateResult(client, undefined);
    await writePurchaseOrderUpdateResult(client, { orden_compra: { id: 1345 } });
    expect(client.getQueryData(DETAIL)).toEqual({ ...row(), detalles: [{ id: 1 }] });
  });
});
