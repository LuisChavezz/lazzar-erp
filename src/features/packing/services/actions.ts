import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  CreatePackingPayload,
  Packing,
  PackingListItem,
  PackingsKpis,
} from "../interfaces/packing.interface";
import type { PackingOnboardingData } from "../interfaces/packing-onboarding.interface";

/**
 * Página de la lista ligera de embarques (`GET /wms/packings/?vista=lista`,
 * `?limit=&offset=`, nucleo-erp#1509), de los almacenes a los que el usuario
 * tiene acceso. `vista` y `limit` son independientes: sin `limit` respondería el
 * arreglo completo. Los parámetros llegan validados desde `useServerTable`.
 */
export const getPackingsPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<PackingListItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<PackingListItem>>("/wms/packings/", {
    params: { ...params, vista: "lista" },
  });
  return data;
};

/** KPIs de todos los embarques visibles, sin cancelados (`GET /wms/packings/kpis/`). */
export const getPackingsKpis = async (): Promise<PackingsKpis> => {
  const { data } = await v1_api.get<PackingsKpis>("/wms/packings/kpis/");
  return data;
};

/**
 * Detalle de UN packing (`GET /wms/packings/{id}/`).
 *
 * Responde el `PackingSerializer` completo, con renglones y cajas: la fila del
 * listado (`PackingListItem`) no los trae. Lo usan el detalle (listado, hoja
 * "Documentos" del pedido y bitácora, vía `usePackingDetail`) y el PDF. Fuera de
 * alcance (otro almacén/tenant) responde `404`.
 */
export const getPackingDetail = async (id: number): Promise<Packing> => {
  const response = await v1_api.get<Packing>(`/wms/packings/${id}/`);
  return response.data;
};

/**
 * Datos de onboarding para armar un packing (`GET /wms/packings/onboarding/`).
 *
 * Sin `pickingId` devuelve solo el catálogo de pickings candidatos. Con
 * `pickingId` añade el picking elegido y `packing_detalle`: el pendiente real
 * por empacar por línea. Ese pendiente cambia con el tiempo, así que el hook
 * que consume esta acción no lo cachea por mucho (ver `usePackingOnboarding`).
 */
export const getPackingOnboarding = async (
  pickingId?: number | null,
): Promise<PackingOnboardingData> => {
  const response = await v1_api.get<PackingOnboardingData>(
    "/wms/packings/onboarding/",
    pickingId ? { params: { picking: pickingId } } : undefined,
  );
  return response.data;
};

/**
 * Crea un packing (`POST /wms/packings/`, idéntico a
 * `POST .../onboarding/`). El payload lleva `picking_detalle`: la cantidad a
 * empacar por línea de picking.
 */
export const createPacking = async (data: CreatePackingPayload): Promise<Packing> => {
  const response = await v1_api.post<Packing>("/wms/packings/", data);
  return response.data;
};

/**
 * Cancela un embarque (`POST /wms/packings/{id}/cancelar/`, #1348). No mueve
 * inventario: el surtido vuelve a quedar por empacar. Responde el
 * `PackingSerializer` (la forma del detalle, no la de la lista). Con un despacho
 * activo responde `400 {"packing": "Tiene despachos activos: … Cancélalos primero."}`.
 */
export const cancelPacking = async ({ id, motivo }: { id: number; motivo: string }): Promise<Packing> => {
  const response = await v1_api.post<Packing>(`/wms/packings/${id}/cancelar/`, { motivo });
  return response.data;
};
