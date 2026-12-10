import { v1_api } from "@/src/api/v1.api";
import type { CreateSubmission } from "@/src/hooks/usePendingCreate";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  Packing,
  PackingListItem,
  PackingsKpis,
} from "../interfaces/packing.interface";
import type {
  PackingOnboardingData,
  PackingOnboardingPicking,
} from "../interfaces/packing-onboarding.interface";
import {
  toCatalogSelectorQuery,
  type CatalogSelectorParams,
} from "@/src/utils/catalogSelectorQuery";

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
 * Lo del surtido elegido para armar un packing
 * (`GET /wms/packings/onboarding/?picking=&vista=detalle`, EC-987): `picking`
 * y `packing_detalle`, el pendiente real por empacar por línea, sin la lista de
 * candidatos (esa sale de `getPickingSelector`). Ese pendiente cambia con el
 * tiempo, así que el hook que consume esta acción no lo cachea por mucho (ver
 * `usePackingOnboarding`). Un surtido que ya no se puede empacar es un 400 con
 * la clave `picking`.
 */
export const getPackingOnboarding = async (
  pickingId: number,
): Promise<PackingOnboardingData> => {
  const response = await v1_api.get<PackingOnboardingData>("/wms/packings/onboarding/", {
    params: { picking: pickingId, vista: "detalle" },
  });
  return response.data;
};

/**
 * Surtidos por empacar (`GET /wms/pickings/selector/`, EC-987): los mismos
 * candidatos del onboarding de packing, sin su tope de 50, con búsqueda en el
 * servidor (`q`: folio, pedido, cliente, almacén o almacén actual), paginados y
 * del más reciente al más antiguo. Contrato de EC-886 (`q`, `limit`, `offset`,
 * `ids`); `ids` no salta las exclusiones: un surtido que ya no se puede empacar
 * no regresa. Pide `C-WMS-PACKING`.
 */
export const getPickingSelector = async (
  params: CatalogSelectorParams,
): Promise<PaginatedListResponse<PackingOnboardingPicking>> => {
  const response = await v1_api.get<PaginatedListResponse<PackingOnboardingPicking>>(
    "/wms/pickings/selector/",
    { params: toCatalogSelectorQuery(params) },
  );
  return response.data;
};

/**
 * Crea un packing (`POST /wms/packings/`, idéntico a `POST .../onboarding/`).
 * El payload (`CreatePackingPayload`) lleva `cajas`, cada una con su
 * `contenido`: la cantidad, en piezas enteras, por línea de picking.
 *
 * Viaja con `Idempotency-Key` y el cuerpo YA SERIALIZADO (ver
 * `usePendingCreate`): un reenvío lleva exactamente los mismos bytes y responde
 * el embarque ya creado en su estado actual, sin otro folio (nucleo-erp#1814).
 * La misma clave con otro cuerpo responde `400`.
 */
export const createPacking = async ({ key, body }: CreateSubmission): Promise<Packing> => {
  const response = await v1_api.post<Packing>("/wms/packings/", body, {
    headers: { "Idempotency-Key": key },
  });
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
