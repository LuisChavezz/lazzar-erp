import { expect, test } from "@playwright/test";
import { QueryClient, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { mayHaveSavedPacking } from "@/src/features/packing/hooks/useCreatePacking";
import { invalidateAfterPackingCreation } from "@/src/features/packing/utils/invalidateAfterPackingCreation";
import { invalidateAfterShipmentDelivery } from "@/src/features/shipping/hooks/useDeliverShipment";
import { invalidateAfterShipmentCreation } from "@/src/features/shipping/utils/invalidateAfterShipmentCreation";
import { invalidateAfterWmsCancellation } from "@/src/features/wms-cancellations/utils/invalidateAfterWmsCancellation";

/**
 * EC-992: qué se relee tras registrar un embarque o un envío, y al entregar o
 * cancelar. Cada caso siembra las consultas reales y mira cuáles quedan viejas.
 */

const KEYS = {
  packingsList: ["packings", "list", { limit: 20 }],
  packingsKpis: ["packings", "kpis"],
  packingDetail: ["packing-detail", 7],
  packingOnboarding: ["packing-onboarding", null],
  pickingsList: ["pickings", "list", { limit: 20 }],
  pickingsResumen: ["pickings", "resumen", {}],
  shipmentsList: ["shipments", "list", { limit: 20 }],
  shipmentsFiltros: ["shipments", "filtros"],
  shipmentDetail: ["shipment-detail", 54],
  otherShipmentDetail: ["shipment-detail", 55],
  shippingCatalog: ["shipping-onboarding", null],
  surtidoPedidos: ["surtido-pedidos", "list", {}],
  pedidoDocumentos: ["pedido-documentos", 2129],
} satisfies Record<string, QueryKey>;

const seed = () => {
  const qc = new QueryClient();
  Object.values(KEYS).forEach((key) => qc.setQueryData(key, { ok: true }));
  return qc;
};
const stale = (qc: QueryClient) =>
  Object.entries(KEYS)
    .filter(([, key]) => qc.getQueryState(key)?.isInvalidated)
    .map(([name]) => name)
    .sort();

test("registrar un embarque relee también surtidos y el catálogo de Nuevo envío", async () => {
  const qc = seed();
  await invalidateAfterPackingCreation(qc);
  expect(stale(qc)).toEqual(
    [
      "packingsList",
      "packingsKpis",
      "packingOnboarding",
      "pickingsList",
      "pickingsResumen",
      "shippingCatalog",
      "surtidoPedidos",
      "pedidoDocumentos",
    ].sort(),
  );
});

test("un alta de embarque sin confirmar es la de red o cualquier 5xx, no un 4xx", () => {
  const response = (status: number, data: unknown) =>
    new AxiosError("falló", "ERR_BAD_RESPONSE", undefined, undefined, {
      status,
      statusText: "",
      data,
      headers: {},
      config: { headers: new AxiosHeaders() },
    });
  expect(mayHaveSavedPacking(new AxiosError("Network Error", "ERR_NETWORK"))).toBe(true);
  expect(mayHaveSavedPacking(new AxiosError("timeout", "ECONNABORTED"))).toBe(true);
  expect(mayHaveSavedPacking(response(502, "<html>Bad Gateway</html>"))).toBe(true);
  expect(mayHaveSavedPacking(response(500, { detail: "Error interno." }))).toBe(true);
  expect(mayHaveSavedPacking(response(400, { picking: "No se puede empacar." }))).toBe(false);
  expect(mayHaveSavedPacking(response(403, { detail: "Sin permiso." }))).toBe(false);
  expect(mayHaveSavedPacking(new Error("otro"))).toBe(false);
});

test("registrar un envío relee surtidos, pero no los embarques", async () => {
  const qc = seed();
  await invalidateAfterShipmentCreation(qc);
  expect(stale(qc)).toEqual(
    [
      "pickingsList",
      "pickingsResumen",
      "shipmentsList",
      "shipmentsFiltros",
      "shippingCatalog",
      "surtidoPedidos",
      "pedidoDocumentos",
    ].sort(),
  );
});

test("entregar relee el listado y solo el detalle de ese envío", () => {
  const qc = seed();
  invalidateAfterShipmentDelivery(qc, 54);
  expect(stale(qc)).toEqual(["shipmentDetail", "shipmentsFiltros", "shipmentsList"]);
});

test("cancelar relee también los detalles de envío", async () => {
  const qc = seed();
  await invalidateAfterWmsCancellation(qc);
  expect(stale(qc)).toEqual(Object.keys(KEYS).sort());
});
