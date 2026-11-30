import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  CreateShipmentPayload,
  DeliverShipmentPayload,
  Shipment,
  ShipmentListItem,
  ShipmentsFiltros,
} from "../interfaces/shipping.interface";
import type { ShipmentOnboardingData } from "../interfaces/shipping-onboarding.interface";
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
 * Datos de onboarding para armar un despacho
 * (`GET /wms/despachos/onboarding/`).
 *
 * Sin `packingId` devuelve solo el catálogo de packings candidatos. Con
 * `packingId` añade el packing elegido y `despacho_detalle`: la elegibilidad
 * de despacho por línea, que cambia con el tiempo — por eso el hook que
 * consume esta acción casi no la cachea (ver `useShippingOnboarding`).
 *
 * El id se filtra a entero positivo ANTES de mandarlo: un `?packing` no
 * numérico revienta el endpoint con un `500` sin capturar (bug confirmado del
 * backend). Con un valor no válido se pide el catálogo a secas, que es
 * exactamente lo que la UI necesita cuando todavía no hay packing elegido.
 */
export const getShippingOnboarding = async (
  packingId?: number | null,
): Promise<ShipmentOnboardingData> => {
  const isValidId =
    typeof packingId === "number" && Number.isInteger(packingId) && packingId > 0;
  const response = await v1_api.get<ShipmentOnboardingData>(
    "/wms/despachos/onboarding/",
    isValidId ? { params: { packing: packingId } } : undefined,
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
