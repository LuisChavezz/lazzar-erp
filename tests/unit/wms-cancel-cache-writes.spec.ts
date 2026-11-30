import { expect, test } from "@playwright/test";
import { QueryClient } from "@tanstack/react-query";
import { packingCancelAction } from "@/src/features/packing/utils/packingCancelAction";
import { pickingCancelAction } from "@/src/features/picking/utils/pickingCancelAction";
import { shipmentCancelAction } from "@/src/features/shipping/utils/shipmentCancelAction";
import { transferRevertAction } from "@/src/features/stock-transfers/utils/transferRevertAction";
import { writeShipmentResult } from "@/src/features/shipping/utils/shipmentCacheWrites";
import type { Packing, PackingListItem } from "@/src/features/packing/interfaces/packing.interface";
import type { Picking, PickingListItem } from "@/src/features/picking/interfaces/picking.interface";
import type { Shipment, ShipmentListItem } from "@/src/features/shipping/interfaces/shipping.interface";
import type { RevertTransferenciaResult } from "@/src/features/stock-transfers/services/actions";

/**
 * EC-945: lo que cada cancelación escribe en caché con la respuesta del backend
 * ANTES de invalidar (EC-927), para que un refetch fallido no deje el documento
 * ofreciendo la acción otra vez. Cada `applyResult` corre contra un
 * `QueryClient` con listas y detalles sembrados. Corren con `npm run test:unit`.
 */

const CANCELADO = {
  motivo_cancelacion: "PRUEBA",
  fecha_cancelacion: "2026-11-24T19:00:00Z",
  cancelado_por: 4,
  cancelado_por_nombre: "Luis",
};

test("surtido: parcha solo los campos de estado en cada página {results} y reemplaza su detalle", async () => {
  const qc = new QueryClient();
  const row = (id: number, piezas: number) => ({ id, folio: `PICK-${id}`, estado: "Completado", piezas }) as PickingListItem;
  const pageKey = ["pickings", "list", { page: 1 }];
  const otherPageKey = ["pickings", "list", { page: 2 }];
  const resumenKey = ["pickings", "resumen", {}];
  const resumen = { total: 2 };
  qc.setQueryData(pageKey, { count: 2, results: [row(5, 2), row(6, 3)] });
  qc.setQueryData(otherPageKey, { count: 2, results: [row(9, 1)] });
  qc.setQueryData(resumenKey, resumen);
  qc.setQueryData(["picking-detail", 5], { picking: { id: 5, estado: "Completado", picking_detalle: [] }, fetchedAt: 1 });

  const response = { id: 5, folio: "PICK-5", estado: "Cancelado", picking_detalle: [{ id: 1 }], ...CANCELADO } as unknown as Picking;
  await pickingCancelAction(5).applyResult(qc, response);

  const page = qc.getQueryData<{ count: number; results: PickingListItem[] }>(pageKey)!;
  expect(page.count).toBe(2);
  expect(page.results[0]).toEqual({ ...row(5, 2), estado: "Cancelado", ...CANCELADO });
  expect(page.results[1]).toEqual(row(6, 3));
  expect(qc.getQueryData(otherPageKey)).toEqual({ count: 2, results: [row(9, 1)] });
  expect(qc.getQueryData(resumenKey)).toBe(resumen);
  const detail = qc.getQueryData<{ picking: Picking; fetchedAt: number }>(["picking-detail", 5])!;
  expect(detail.picking).toEqual(response);
  expect(detail.fetchedAt).toBeGreaterThan(1);
});

test("embarque: en la fila ligera solo cambia `estado` y el detalle por id se fusiona", async () => {
  const qc = new QueryClient();
  const row = (id: number) =>
    ({ id, folio: `PACK-${id}`, estado: "PENDIENTE", numero_cajas: 2, peso_total: "4.500", piezas: 12 }) as PackingListItem;
  const pageKey = ["packings", "list", { limit: 20, offset: 0 }];
  const kpis = { total_cajas: 4 };
  const detail = { id: 70, folio: "PACK-70", estado: "PENDIENTE", packing_detalle: [] } as unknown as Packing;
  qc.setQueryData(pageKey, { count: 2, results: [row(70), row(71)] });
  qc.setQueryData(["packings", "kpis"], kpis);
  qc.setQueryData(["packing-detail", 70], { ...detail, observaciones: "sigue" });

  const response = { ...detail, estado: "CANCELADO", ...CANCELADO } as Packing;
  await packingCancelAction(70).applyResult(qc, response);

  expect(qc.getQueryData(pageKey)).toEqual({ count: 2, results: [{ ...row(70), estado: "CANCELADO" }, row(71)] });
  // Los KPIs los recalcula el backend: los trae la invalidación.
  expect(qc.getQueryData(["packings", "kpis"])).toBe(kpis);
  expect(qc.getQueryData(["packing-detail", 70])).toEqual({ ...response, observaciones: "sigue" });
});

const shipmentRow = (id: number) =>
  ({
    id,
    estado: "ACTIVO",
    packing_folio: `PACK-${id}`,
    fecha_entrega: null,
    piezas: 50,
    lineas: 3,
    cajas: 2,
  }) as ShipmentListItem;

test("envío cancelado: cada fila conserva piezas, líneas y cajas, y el detalle queda completo", async () => {
  const qc = new QueryClient();
  const allKey = ["shipments", "list", { limit: 20 }];
  const activeKey = ["shipments", "list", { estado: "ACTIVO", limit: 20 }];
  const filtros = { mes: [], clientes: [{ id: 55, nombre: "Ana" }], transportes: [] };
  qc.setQueryData(allKey, { count: 2, results: [shipmentRow(55), shipmentRow(54)] });
  qc.setQueryData(activeKey, { count: 1, results: [shipmentRow(55)] });
  qc.setQueryData(["shipments", "filtros"], filtros);
  // Un detalle viejo de antes de cancelar: lo reemplaza la respuesta.
  qc.setQueryData(["shipment-detail", 55], { id: 55, estado: "ACTIVO", despacho_detalle: [] });

  const response = {
    id: 55,
    estado: "CANCELADO",
    packing_folio: "PACK-55",
    fecha_entrega: null,
    despacho_detalle: [{ id: 1 }],
    ...CANCELADO,
  } as unknown as Shipment;
  await shipmentCancelAction(55).applyResult(qc, response);

  const cancelled = { ...shipmentRow(55), estado: "CANCELADO" };
  expect(qc.getQueryData(allKey)).toEqual({ count: 2, results: [cancelled, shipmentRow(54)] });
  // Sigue en la variante filtrada hasta el refetch: la invalidación decide su lugar.
  expect(qc.getQueryData(activeKey)).toEqual({ count: 1, results: [cancelled] });
  expect(qc.getQueryData(["shipments", "filtros"])).toBe(filtros);
  expect(qc.getQueryData(["shipment-detail", 55])).toEqual(response);
});

test("envío entregado: en la fila solo cambia `fecha_entrega`", async () => {
  const qc = new QueryClient();
  const listKey = ["shipments", "list", { limit: 20 }];
  qc.setQueryData(listKey, { count: 2, results: [shipmentRow(55), shipmentRow(54)] });
  const response = {
    id: 55,
    estado: "ACTIVO",
    fecha_entrega: "2026-11-30T10:00:00-06:00",
    recibio: "Ana",
    despacho_detalle: [],
  } as unknown as Shipment;

  // Lo que escribe `useDeliverShipment`.
  await writeShipmentResult(qc, 55, response, ["fecha_entrega"]);

  expect(qc.getQueryData(listKey)).toEqual({
    count: 2,
    results: [{ ...shipmentRow(55), fecha_entrega: "2026-11-30T10:00:00-06:00" }, shipmentRow(54)],
  });
  expect(qc.getQueryData(["shipment-detail", 55])).toEqual(response);
});

test("envío: una respuesta con otra forma o de otro envío no escribe nada", async () => {
  const qc = new QueryClient();
  const listKey = ["shipments", "list", { limit: 20 }];
  const page = { count: 1, results: [shipmentRow(55)] };
  qc.setQueryData(listKey, page);
  await shipmentCancelAction(55).applyResult(qc, { id: 55 } as Shipment);
  await shipmentCancelAction(55).applyResult(qc, undefined as unknown as Shipment);
  await shipmentCancelAction(55).applyResult(qc, {
    id: 54,
    estado: "CANCELADO",
    despacho_detalle: [],
  } as unknown as Shipment);
  expect(qc.getQueryData(listKey)).toBe(page);
  expect(qc.getQueryData(["shipment-detail", 55])).toBeUndefined();
  expect(qc.getQueryData(["shipment-detail", 54])).toBeUndefined();
});

test("traspaso: reemplaza solo la original en el listado y la fusiona en su detalle, que conserva sus líneas", async () => {
  const qc = new QueryClient();
  const original = { id: 44, folio: "TR-44", status: "COMPLETADA", reversa: null, reversa_folio: null };
  const otra = { id: 43, folio: "TR-43", status: "COMPLETADA" };
  qc.setQueryData(["transferencias"], [original, otra]);
  qc.setQueryData(["transferencia-detail", 44], { ...original, transferencia_detalle: [{ id: 1 }] });

  const result = {
    original: { ...original, status: "CANCELADA", reversa: 45, reversa_folio: "TR-45", ...CANCELADO },
    reversa: { id: 45, folio: "TR-45", status: "COMPLETADA", reversa_de: 44, reversa_de_folio: "TR-44" },
  } as unknown as RevertTransferenciaResult;
  await transferRevertAction(44).applyResult(qc, result);

  // La reversa es una fila nueva: su lugar lo decide el refetch, no se inserta.
  expect(qc.getQueryData(["transferencias"])).toEqual([result.original, otra]);
  expect(qc.getQueryData(["transferencia-detail", 44])).toEqual({
    ...result.original,
    transferencia_detalle: [{ id: 1 }],
  });
  expect(qc.getQueryData(["transferencia-detail", 45])).toBeUndefined();
});
