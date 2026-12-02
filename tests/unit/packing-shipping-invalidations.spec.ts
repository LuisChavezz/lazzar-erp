import { expect, test } from "@playwright/test";
import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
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
  packingCatalog: ["packing-onboarding", "pickings-selector", { limit: 50 }],
  packingScoped: ["packing-onboarding", 315],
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

for (const outcome of ["saved", "unconfirmed"] as const) {
  test(`alta de embarque (${outcome}): invalida también surtidos y el catálogo de Nuevo envío`, async () => {
    const qc = seed();
    await invalidateAfterPackingCreation(qc, outcome);
    expect(stale(qc)).toEqual(
      [
        "packingsList",
        "packingsKpis",
        "packingCatalog",
        "packingScoped",
        "pickingsList",
        "pickingsResumen",
        "shippingCatalog",
        "surtidoPedidos",
        "pedidoDocumentos",
      ].sort(),
    );
  });
}

/** El Paso 2 abierto (surtido 315 montado) con el catálogo del Paso 1 en caché, sin montar. */
const openStep2 = async () => {
  const qc = new QueryClient();
  const requests = { catalog: 0, scoped: 0 };
  await qc.prefetchQuery({
    queryKey: KEYS.packingCatalog,
    queryFn: () => ({ n: (requests.catalog += 1) }),
  });
  const observer = new QueryObserver(qc, {
    queryKey: KEYS.packingScoped,
    queryFn: () => ({ n: (requests.scoped += 1) }),
  });
  const close = observer.subscribe(() => {});
  await expect.poll(() => requests.scoped).toBe(1);
  return { qc, requests, close };
};

test("alta exitosa: relee el catálogo del Paso 1 pero no el surtido recién empacado", async () => {
  const { qc, requests, close } = await openStep2();
  await invalidateAfterPackingCreation(qc, "saved");
  expect(requests).toEqual({ catalog: 2, scoped: 1 });
  close();
});

test("alta sin confirmar: el Paso 2 no se relee, solo queda viejo", async () => {
  const { qc, requests, close } = await openStep2();
  await invalidateAfterPackingCreation(qc, "unconfirmed");
  expect(requests).toEqual({ catalog: 1, scoped: 1 });
  expect(qc.getQueryState(KEYS.packingScoped)?.isInvalidated).toBe(true);
  expect(qc.getQueryState(KEYS.packingCatalog)?.isInvalidated).toBe(true);
  close();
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
