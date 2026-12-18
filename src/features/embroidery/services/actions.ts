import { v1_api } from "@/src/api/v1.api";
import type { WorkOrderCancelResponse } from "@/src/features/work-order-cancellation/interfaces/work-order-cancellation.interface";
import type {
  BordadoAvance,
  CreateAvancePayload,
  CreateEmbroideryOrderPayload,
  EmbroideryOnboardingPedidoData,
  EmbroideryOrder,
  EmbroideryOrderDetail,
  EmbroideryOrderListRow,
  UpdateEmbroideryOrderPayload,
} from "../interfaces/embroidery.interface";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type { WorkOrderPedidoSelectorRow } from "@/src/interfaces/work-order-pedido-selector.interface";
import { toCatalogSelectorQuery, type CatalogSelectorParams } from "@/src/utils/catalogSelectorQuery";

/**
 * Una página del listado de órdenes de bordado en MODO SERVIDOR
 * (`GET /produccion/orden-bordado/`, EC-1047): filtros, búsqueda, orden y
 * `limit`/`offset`, con la fila ligera (`ligero=true`, sin `detalles`). Los
 * parámetros llegan ya armados por `workOrderListRequest`.
 */
export const getEmbroideryOrdersPage = async (
  params: Readonly<Record<string, string | number>>,
): Promise<PaginatedListResponse<EmbroideryOrderListRow>> => {
  const response = await v1_api.get<PaginatedListResponse<EmbroideryOrderListRow>>(
    "/produccion/orden-bordado/",
    { params },
  );
  return response.data;
};

/**
 * Detalle de UNA orden de bordado (`GET /produccion/orden-bordado/{id}/`).
 *
 * Hace falta una llamada propia —el diálogo ya NO se arma con la fila del
 * listado— porque desde que el backend separó los serializers las dos
 * respuestas dejaron de coincidir. El detalle trae, y el listado no:
 *  - por renglón, `cantidad_pedido`/`cantidad_asignada`/`cantidad_pendiente`
 *    (el contexto de parcialidad de la línea) y `ubicaciones`;
 *  - `otras_ordenes_del_pedido` y `reparto_por_talla_aproximado`.
 *
 * El detalle SÍ trae, además, los tres campos de cobertura
 * (`cobertura_completa`/`cantidad_cubierta`/`cantidad_contratada`): desde que
 * `OrdenBordadoRetrieveSerializer` HEREDA de `OrdenBordadoListSerializer` los
 * declara con el mismo nombre. Este comentario afirmaba lo contrario —"el
 * detalle NO trae los tres campos de cobertura; ninguna respuesta contiene a la
 * otra"—, que era cierto antes de esa herencia y hoy no: tanto el diálogo como
 * la página de detalle los leen de ESTA respuesta, sin tocar la fila del
 * listado. El detalle es hoy un superconjunto del renglón del listado.
 *
 * `pedido_vinculado` (`{id, folio}` del pedido madre) es propio del detalle: el
 * listado no lo declara.
 *
 * Fuera de alcance (otra empresa/sucursal) responde `404`, no `403`: el
 * `get_queryset()` acotado por tenant es el mismo que usa el listado, así que
 * un id ajeno no se distingue de uno inexistente.
 */
export const getEmbroideryOrderDetail = async (
  id: number,
): Promise<EmbroideryOrderDetail> => {
  const response = await v1_api.get<EmbroideryOrderDetail>(
    `/produccion/orden-bordado/${id}/`,
  );
  return response.data;
};

/**
 * El pedido elegido para el Paso 2 del alta
 * (`GET /produccion/orden-bordado/onboarding/?pedido=&vista=detalle`, EC-1097):
 * `{pedidos: [fila]}` con la fila completa del onboarding —`detalles` por
 * talla con lo pedido, lo ya programado en otras OB y el saldo—, o
 * `{pedidos: []}` si el pedido no existe, está fuera de alcance o ya no es
 * elegible (cubierto, retenido, sin programar). Sin `operadores` ni `preview`.
 *
 * Ese saldo es dato vivo —otra OB del mismo pedido lo reduce—, así que la
 * respuesta no se cachea como catálogo estable: ver `useEmbroideryOnboardingPedido`.
 */
export const getEmbroideryOnboardingPedido = async (
  pedidoId: number,
): Promise<EmbroideryOnboardingPedidoData> => {
  const response = await v1_api.get<EmbroideryOnboardingPedidoData>(
    "/produccion/orden-bordado/onboarding/",
    { params: { pedido: pedidoId, vista: "detalle" } },
  );
  return response.data;
};

/**
 * Pedidos que se pueden elegir para una orden de bordado, con búsqueda en el
 * servidor (`GET /produccion/orden-bordado/onboarding/pedidos/`, EC-1096):
 * `q` (folio, cliente o id exacto del pedido, con o sin "#", nucleo-erp#1864),
 * `limit`/`offset` e `ids` (lo ya elegido, sin `q` ni la elegibilidad). Fila
 * ligera, sin `detalles`. Pide `R-PRODUCCION-OB`.
 */
export const getEmbroideryPedidoSelector = async (
  params: CatalogSelectorParams,
): Promise<PaginatedListResponse<WorkOrderPedidoSelectorRow>> => {
  const response = await v1_api.get<PaginatedListResponse<WorkOrderPedidoSelectorRow>>(
    "/produccion/orden-bordado/onboarding/pedidos/",
    { params: toCatalogSelectorQuery(params) },
  );
  return response.data;
};

/**
 * Crea una orden de bordado (`POST /produccion/orden-bordado/onboarding/`).
 *
 * Se usa la ruta `onboarding/` y NO el `POST /produccion/orden-bordado/` a
 * secas: comparten serializer y service, pero el segundo responde `200` en vez
 * del `201` que corresponde a una creación.
 *
 * La respuesta trae la orden ya creada con el mismo shape del listado — de ahí
 * sale el `folio_bordado` REAL (el único válido para mostrarle al usuario).
 *
 * `data.detalles_override` es opcional: presente, la orden cubre SOLO esas
 * líneas con esas cantidades (parcial); ausente, el service programa el 100%
 * de las tallas con bordado del pedido, que es lo que hace el alta de un solo
 * paso actual. Ver `CreateEmbroideryOrderPayload`.
 *
 * Toda ruta de rechazo ocurre ANTES de `generate_ob_folio` y el service es
 * `@transaction.atomic`: un error no consume folio ni deja renglones sueltos.
 */
export const createEmbroideryOrder = async (
  data: CreateEmbroideryOrderPayload,
): Promise<EmbroideryOrder> => {
  const response = await v1_api.post<EmbroideryOrder>(
    "/produccion/orden-bordado/onboarding/",
    data,
  );
  return response.data;
};

/**
 * Actualiza parcialmente una orden de bordado
 * (`PATCH /produccion/orden-bordado/{id}/`).
 *
 * Solo se envían los campos que cambian (ver `UpdateEmbroideryOrderPayload`).
 *
 * NO devuelve nada, y es a propósito: la respuesta del PATCH **no** tiene la
 * forma del detalle. El `get_serializer_class` del ViewSet solo enruta a
 * `OrdenBordadoRetrieveSerializer` cuando la acción es `retrieve`;
 * `partial_update` cae al `OrdenBordadoSerializer` base, que no declara
 * `avances`, `resumen_avance`, `otras_ordenes_del_pedido`, `pedido_vinculado`
 * ni los tres campos de cobertura, y cuyos `detalles` son los del serializer
 * ligero (sin `ubicaciones`/`configuracion`).
 *
 * Antes se tipaba `Promise<EmbroideryOrderDetail>`, que era una promesa falsa:
 * no rompía nada solo porque el hook descarta la respuesta e invalida el
 * detalle, pero invitaba al atajo habitual del repo
 * (`onSuccess: (data) => queryClient.setQueryData(key, data)`), que habría
 * metido en la caché un objeto sin `resumen_avance` y reventado la ficha. Para
 * refrescar la vista se re-consulta el detalle; ver `useUpdateEmbroideryOrder`.
 */
export const updateEmbroideryOrder = async (
  id: number,
  data: Partial<UpdateEmbroideryOrderPayload>,
): Promise<void> => {
  await v1_api.patch(`/produccion/orden-bordado/${id}/`, data);
};

/**
 * Registra un avance de bordado (`POST /produccion/bordado-avances/`).
 *
 * `usuario` NO se envía: el backend lo inyecta con el usuario autenticado.
 */
export const createAvance = async (
  data: CreateAvancePayload,
): Promise<BordadoAvance> => {
  const response = await v1_api.post<BordadoAvance>(
    "/produccion/bordado-avances/",
    data,
  );
  return response.data;
};

/**
 * Elimina un avance de bordado
 * (`DELETE /produccion/bordado-avances/{id}/`).
 */
export const deleteAvance = async (id: number): Promise<void> => {
  await v1_api.delete(`/produccion/bordado-avances/${id}/`);
};

/**
 * Cancela la orden de bordado con motivo (`POST /produccion/orden-bordado/{id}/cancelar/`,
 * nucleo-erp#1355). El `PATCH` de estatus ya no cancela (responde `400`).
 */
export const cancelEmbroideryOrder = async (id: number, motivo: string): Promise<WorkOrderCancelResponse> => {
  const response = await v1_api.post<WorkOrderCancelResponse>(`/produccion/orden-bordado/${id}/cancelar/`, { motivo });
  return response.data;
};
