import { v1_api } from "@/src/api/v1.api";
import type { WorkOrderCancelResponse } from "@/src/features/work-order-cancellation/interfaces/work-order-cancellation.interface";
import type {
  CreatedReflectiveOrder,
  CreateReflectiveOrderPayload,
  ReflectiveOnboardingCatalogData,
  ReflectiveOnboardingPedidoData,
  ReflectiveOrderDetail,
  ReflectiveOrderListRow,
  UpdateReflectiveOrderPayload,
} from "../interfaces/reflective-order.interface";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type { WorkOrderPedidoSelectorRow } from "@/src/interfaces/work-order-pedido-selector.interface";
import { toCatalogSelectorQuery, type CatalogSelectorParams } from "@/src/utils/catalogSelectorQuery";

/**
 * Una página del listado de órdenes de reflejante en MODO SERVIDOR
 * (`GET /produccion/orden-reflejante/`, EC-1047): filtros, búsqueda, orden y `limit`/`offset`, con la
 * fila ligera (`ligero=true`, sin `detalles`). Los parámetros llegan ya
 * armados por `workOrderListRequest`.
 */
export const getReflectiveOrdersPage = async (
  params: Readonly<Record<string, string | number>>,
): Promise<PaginatedListResponse<ReflectiveOrderListRow>> => {
  const response = await v1_api.get<PaginatedListResponse<ReflectiveOrderListRow>>("/produccion/orden-reflejante/", { params });
  return response.data;
};

/**
 * Detalle de UNA orden de reflejante (`GET /produccion/orden-reflejante/{id}/`).
 *
 * Hace falta una llamada propia —el diálogo ya NO se arma con la fila del
 * listado— porque desde que el backend separó los serializers las dos
 * respuestas dejaron de coincidir. El detalle trae, y el listado no:
 *  - por renglón, `cantidad_pedido`/`cantidad_asignada`/`cantidad_pendiente`
 *    (el contexto de parcialidad de la línea) y el `reflejante_config` crudo;
 *  - `otras_ordenes_del_pedido` y `reparto_por_talla_aproximado`.
 *
 * Al revés SÍ contiene: `OrdenReflejanteRetrieveSerializer` hereda de
 * `OrdenReflejanteListSerializer`, así que el detalle también declara los tres
 * campos de cobertura. Aun así el diálogo consulta por id en vez de leer la
 * fila: el enlace del 409 de duplicado nombra una orden que puede no estar en
 * la lista cargada.
 *
 * Fuera de alcance (otra empresa/sucursal) responde `404`, no `403`: el
 * `get_queryset()` acotado por tenant es el mismo que usa el listado, así que
 * un id ajeno no se distingue de uno inexistente.
 */
export const getReflectiveOrderDetail = async (
  id: number,
): Promise<ReflectiveOrderDetail> => {
  const response = await v1_api.get<ReflectiveOrderDetail>(
    `/produccion/orden-reflejante/${id}/`,
  );
  return response.data;
};

/**
 * Catálogos del Paso 1 del alta de orden de reflejante
 * (`GET /produccion/orden-reflejante/onboarding/?vista=catalogos`, EC-1097):
 * solo `preview.folio_or_sugerido`, sin la lista de pedidos (se eligen en
 * `onboarding/pedidos/`) ni `operadores`. Fuera de alcance responde `200` con
 * el folio en `null`, no un error.
 */
export const getReflectiveOnboardingCatalog = async (): Promise<ReflectiveOnboardingCatalogData> => {
  const response = await v1_api.get<ReflectiveOnboardingCatalogData>(
    "/produccion/orden-reflejante/onboarding/",
    { params: { vista: "catalogos" } },
  );
  return response.data;
};

/**
 * El pedido elegido para el Paso 2
 * (`GET /produccion/orden-reflejante/onboarding/?pedido=&vista=detalle`,
 * EC-1097): `{pedidos: [fila]}` con sus `detalles` por talla —lo pedido, lo ya
 * programado en otras OR y el saldo—, o `{pedidos: []}` si no existe, está
 * fuera de alcance o ya no es elegible. Ese saldo es dato vivo: ver
 * `useReflectiveOnboardingPedido`.
 */
export const getReflectiveOnboardingPedido = async (
  pedidoId: number,
): Promise<ReflectiveOnboardingPedidoData> => {
  const response = await v1_api.get<ReflectiveOnboardingPedidoData>(
    "/produccion/orden-reflejante/onboarding/",
    { params: { pedido: pedidoId, vista: "detalle" } },
  );
  return response.data;
};

/**
 * Pedidos que se pueden elegir para una orden de reflejante, con búsqueda en
 * el servidor (`GET /produccion/orden-reflejante/onboarding/pedidos/`,
 * EC-1096): `q`, `limit`/`offset` e `ids`. Fila ligera, sin `detalles`. Pide
 * `R-PRODUCCION-OR`.
 */
export const getReflectivePedidoSelector = async (
  params: CatalogSelectorParams,
): Promise<PaginatedListResponse<WorkOrderPedidoSelectorRow>> => {
  const response = await v1_api.get<PaginatedListResponse<WorkOrderPedidoSelectorRow>>(
    "/produccion/orden-reflejante/onboarding/pedidos/",
    { params: toCatalogSelectorQuery(params) },
  );
  return response.data;
};

/**
 * Crea una orden de reflejante (`POST /produccion/orden-reflejante/onboarding/`).
 *
 * Se usa la ruta `onboarding/` y NO el `POST /produccion/orden-reflejante/` a
 * secas: comparten serializer y service, pero el segundo responde `200` en vez
 * del `201` que corresponde a una creación (verificado en
 * `OrdenReflejanteViewSet.create`, que devuelve `status.HTTP_200_OK`).
 *
 * La respuesta trae la orden ya creada — de ahí sale el `folio_reflejante` REAL
 * (el único válido para mostrarle al usuario, frente al `folio_or_sugerido`
 * aproximado del onboarding). OJO: `create` conserva el serializer BASE
 * (`OrdenReflejanteSerializer`), no el del listado, así que la respuesta del
 * POST NO trae los tres campos de cobertura; el listado invalidado los repone.
 *
 * `data.detalles_override` es opcional: presente, la orden cubre SOLO esas
 * líneas con esas cantidades (parcial); ausente, el service programa el 100% de
 * las tallas con reflejante del pedido. Ver `CreateReflectiveOrderPayload`.
 *
 * Toda ruta de rechazo ocurre ANTES de `generate_or_folio` y el service es
 * `@transaction.atomic`: un error no consume folio ni deja renglones sueltos.
 */
export const createReflectiveOrder = async (
  data: CreateReflectiveOrderPayload,
): Promise<CreatedReflectiveOrder> => {
  const response = await v1_api.post<CreatedReflectiveOrder>(
    "/produccion/orden-reflejante/onboarding/",
    data,
  );
  return response.data;
};

/**
 * Edición parcial de una orden de reflejante
 * (`PATCH /produccion/orden-reflejante/{id}/`, nucleo-erp #755): estatus y
 * observaciones (ver `UpdateReflectiveOrderPayload`). Solo se
 * envían los campos que cambian.
 *
 * NO devuelve nada, a propósito: la respuesta es la de
 * `OrdenReflejanteEditarSerializer` (`id`, `folio_reflejante`, estatus,
 * prioridad, `fecha_fin`, `observaciones`), no la forma del detalle. Meterla en
 * la caché con `setQueryData` dejaría la ficha sin `detalles` ni cobertura;
 * para refrescar se re-consulta (ver `useUpdateReflectiveOrder`). Mismo
 * criterio que `updateEmbroideryOrder`.
 *
 * Una orden ya cancelada (`7`) responde `400` con el mensaje bajo la clave
 * `estatus_reflejante`, mande lo que mande el cuerpo.
 */
export const updateReflectiveOrder = async (
  id: number,
  data: UpdateReflectiveOrderPayload,
): Promise<void> => {
  await v1_api.patch(`/produccion/orden-reflejante/${id}/`, data);
};

/**
 * Cancela la orden de reflejante con motivo (`POST /produccion/orden-reflejante/{id}/cancelar/`,
 * nucleo-erp#1355). El `PATCH` de estatus ya no cancela (responde `400`).
 */
export const cancelReflectiveOrder = async (id: number, motivo: string): Promise<WorkOrderCancelResponse> => {
  const response = await v1_api.post<WorkOrderCancelResponse>(`/produccion/orden-reflejante/${id}/cancelar/`, { motivo });
  return response.data;
};
