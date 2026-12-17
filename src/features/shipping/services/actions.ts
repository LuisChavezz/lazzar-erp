import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  CreateShipmentPayload,
  DeliverShipmentPayload,
  Shipment,
  ShipmentListItem,
  ShipmentsFiltros,
} from "../interfaces/shipping.interface";
import type {
  ShipmentOnboardingData,
  ShipmentOnboardingPacking,
} from "../interfaces/shipping-onboarding.interface";
import type { ShipmentTracking } from "../interfaces/shipment-tracking.interface";
import {
  toCatalogSelectorQuery,
  type CatalogSelectorParams,
} from "@/src/utils/catalogSelectorQuery";
import { shipmentsApiParams } from "../utils/shipmentsApiParams";

/**
 * Página de la lista ligera de envíos (`GET /wms/despachos/?vista=lista`,
 * `?limit=&offset=`, nucleo-erp#1509). `vista` y `limit` son independientes: sin
 * `limit` respondería el arreglo completo. Los filtros llegan validados desde
 * `useServerTable`; `rango_piezas` se traduce a `piezas_min`/`piezas_max`
 * (`shipmentsApiParams`).
 */
export const getShipmentsPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<ShipmentListItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<ShipmentListItem>>("/wms/despachos/", {
    params: { ...shipmentsApiParams(params), vista: "lista" },
  });
  return data;
};

/**
 * Meses, clientes y transportes con envíos (`GET /wms/despachos/filtros/`). Sin
 * `estado` a propósito: las opciones no cambian con él (`useShipmentsFiltros`).
 */
export const getShipmentsFiltros = async (): Promise<ShipmentsFiltros> => {
  const { data } = await v1_api.get<ShipmentsFiltros>("/wms/despachos/filtros/");
  return data;
};

/**
 * Detalle de UN envío (`GET /wms/despachos/{id}/`): el `DespachoSerializer`
 * completo, con renglones. Fuera de alcance responde `404`.
 */
export const getShipmentDetail = async (id: number): Promise<Shipment> => {
  const { data } = await v1_api.get<Shipment>(`/wms/despachos/${id}/`);
  return data;
};

/**
 * Rastreo de las guías de UN envío en la paquetería (`GET
 * /wms/despachos/{id}/rastreo/`, nucleo-erp EC-1120). Aparte del detalle: puede
 * tardar hasta ~2 s si DHL está lento, y cada petición actualiza a lo más una
 * guía vencida. Nunca desde el listado.
 */
export const getShipmentTracking = async (id: number): Promise<ShipmentTracking> => {
  const { data } = await v1_api.get<ShipmentTracking>(`/wms/despachos/${id}/rastreo/`);
  return data;
};

/**
 * Lo del embarque elegido para registrar un despacho
 * (`GET /wms/despachos/onboarding/?packing=&vista=detalle`, EC-987): todo menos
 * la lista de candidatos (esa sale de `getPackingSelector`); `choferes` sigue
 * viniendo. Un embarque que ya no se puede enviar, o un id inexistente o fuera
 * del alcance del usuario, es un 400 con la clave `packing` (no un 404).
 */
export const getShippingOnboarding = async (
  packingId: number,
): Promise<ShipmentOnboardingData> => {
  const response = await v1_api.get<ShipmentOnboardingData>("/wms/despachos/onboarding/", {
    params: { packing: packingId, vista: "detalle" },
  });
  return response.data;
};

/**
 * Embarques por despachar (`GET /wms/packings/selector/`, EC-987): los mismos
 * candidatos del onboarding de despacho, sin su tope de 50, con búsqueda en el
 * servidor (`q`: folio, pedido, cliente, almacén o folio del picking),
 * paginados y del más reciente al más antiguo. Contrato de EC-886 (`q`,
 * `limit`, `offset`, `ids`); `ids` no salta las exclusiones. Pide `C-WMS-ENVIO`.
 */
export const getPackingSelector = async (
  params: CatalogSelectorParams,
): Promise<PaginatedListResponse<ShipmentOnboardingPacking>> => {
  const response = await v1_api.get<PaginatedListResponse<ShipmentOnboardingPacking>>(
    "/wms/packings/selector/",
    { params: toCatalogSelectorQuery(params) },
  );
  return response.data;
};

/**
 * Crea un despacho (`POST /wms/despachos/`, idéntico a
 * `POST .../onboarding/`). El body lleva el `packing`, las líneas marcadas y,
 * si se capturó, la `guia`; `envio` se omite a propósito (ver
 * `CreateShipmentPayload`).
 */
export const createShipment = async (data: CreateShipmentPayload): Promise<Shipment> => {
  const response = await v1_api.post<Shipment>("/wms/despachos/", data);
  return response.data;
};

/**
 * Cancela un despacho (`POST /wms/despachos/{id}/cancelar/`, #1348): sus prendas
 * regresan al almacén con una ENTRADA que espeja su SALIDA y sus líneas vuelven a
 * poder despacharse. Responde el `DespachoSerializer` (la forma del detalle) con
 * `estado: "CANCELADO"`. Errores: ver `classifyWmsCancelError`.
 */
export const cancelShipment = async ({ id, motivo }: { id: number; motivo: string }): Promise<Shipment> => {
  const response = await v1_api.post<Shipment>(`/wms/despachos/${id}/cancelar/`, { motivo });
  return response.data;
};

/**
 * Registra la entrega de un despacho (`POST /wms/despachos/{id}/entregar/`,
 * nucleo-erp #1361). Exige `C-WMS-ENVIO`. Llena `fecha_entrega`,
 * `entregado_por` y `recibio`, no cambia `estado` ni mueve inventario, y es
 * definitiva: una sola vez, sin corrección, y desde ahí ya no se cancela.
 * Responde el `DespachoSerializer` (la forma del detalle). Errores:
 * `400 {"fecha_entrega"}` (inválida o futura), `400 {"despacho"}` (cancelado o
 * ya entregado), `403` sin el permiso, `404` de otra empresa o sucursal.
 */
export const deliverShipment = async ({
  id,
  payload,
}: {
  id: number;
  payload: DeliverShipmentPayload;
}): Promise<Shipment> => {
  const response = await v1_api.post<Shipment>(`/wms/despachos/${id}/entregar/`, payload);
  return response.data;
};
