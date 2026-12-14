import { v1_api } from "@/src/api/v1.api";
import type { WorkOrderCancelResponse } from "@/src/features/work-order-cancellation/interfaces/work-order-cancellation.interface";
import type {
  CorteMangaOnboardingCatalogData,
  CorteMangaOnboardingPedidoData,
  CorteMangaOrder,
  CorteMangaOrderListRow,
  CreateCorteMangaOrderPayload,
  UpdateCorteMangaOrderPayload,
} from "../interfaces/corte-manga-order.interface";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type { WorkOrderPedidoSelectorRow } from "@/src/interfaces/work-order-pedido-selector.interface";
import { toCatalogSelectorQuery, type CatalogSelectorParams } from "@/src/utils/catalogSelectorQuery";

/**
 * Una página del listado de órdenes de corte de manga en MODO SERVIDOR
 * (`GET /produccion/orden-corte-manga/`, EC-1047): filtros, búsqueda, orden y `limit`/`offset`, con la
 * fila ligera (`ligero=true`, sin `detalles`). Los parámetros llegan ya
 * armados por `workOrderListRequest`.
 */
export const getCorteMangaOrdersPage = async (
  params: Readonly<Record<string, string | number>>,
): Promise<PaginatedListResponse<CorteMangaOrderListRow>> => {
  const response = await v1_api.get<PaginatedListResponse<CorteMangaOrderListRow>>("/produccion/orden-corte-manga/", { params });
  return response.data;
};

/**
 * Detalle de UNA orden de corte de manga
 * (`GET /produccion/orden-corte-manga/{id}/`).
 *
 * `retrieve` usa `OrdenesCorteMangaRetrieveSerializer`, que no tiene la forma
 * del listado: añade `pedido_vinculado` (con el cliente del pedido, EC-880),
 * la cobertura, las órdenes hermanas, los avances y los renglones COMPLETOS
 * (`corte_manga_config`/`ubicaciones`/`foto`/`notas`), y trae su propio
 * `resumen_avance`. Desde EC-880 también trae `fecha_pedido` y `fecha_vence`.
 * El retorno es `CorteMangaOrder`, con OPCIONALES los campos que solo trae una
 * de las dos acciones.
 *
 * Lo consumen la página de detalle (`CorteMangaOrderPageContent`) y el
 * envoltorio por id del diálogo (`CorteMangaOrderDetailByIdDialog`, que usa la
 * hoja "Documentos" del detalle de pedido), ambos vía
 * `useCorteMangaOrderDetail`.
 *
 * Fuera de alcance (otra empresa/sucursal) responde `404`, no `403`: el
 * `get_queryset()` acotado por tenant es el mismo del listado, así que un id
 * ajeno no se distingue de uno inexistente.
 */
export const getCorteMangaOrderDetail = async (
  id: number,
): Promise<CorteMangaOrder> => {
  const response = await v1_api.get<CorteMangaOrder>(
    `/produccion/orden-corte-manga/${id}/`,
  );
  return response.data;
};

/**
 * Catálogos del Paso 1 del alta de orden de corte de manga
 * (`GET /produccion/orden-corte-manga/onboarding/?vista=catalogos`, EC-1097):
 * solo `preview.folio_ocm_sugerido`, sin la lista de pedidos (se eligen en
 * `onboarding/pedidos/`) ni `operadores`. Fuera de alcance responde `200` con
 * el folio en `null`, no un error.
 */
export const getCorteMangaOnboardingCatalog = async (): Promise<CorteMangaOnboardingCatalogData> => {
  const response = await v1_api.get<CorteMangaOnboardingCatalogData>(
    "/produccion/orden-corte-manga/onboarding/",
    { params: { vista: "catalogos" } },
  );
  return response.data;
};

/**
 * El pedido elegido para el Paso 2
 * (`GET /produccion/orden-corte-manga/onboarding/?pedido=&vista=detalle`,
 * EC-1097): `{pedidos: [fila]}` con sus `detalles` por talla —lo pedido, lo ya
 * programado en otras OCM y el saldo—, o `{pedidos: []}` si no existe, está
 * fuera de alcance o ya no es elegible. Ese saldo es dato vivo: ver
 * `useCorteMangaOnboardingPedido`.
 */
export const getCorteMangaOnboardingPedido = async (
  pedidoId: number,
): Promise<CorteMangaOnboardingPedidoData> => {
  const response = await v1_api.get<CorteMangaOnboardingPedidoData>(
    "/produccion/orden-corte-manga/onboarding/",
    { params: { pedido: pedidoId, vista: "detalle" } },
  );
  return response.data;
};

/**
 * Pedidos que se pueden elegir para una orden de corte de manga, con búsqueda
 * en el servidor (`GET /produccion/orden-corte-manga/onboarding/pedidos/`,
 * EC-1096): `q`, `limit`/`offset` e `ids`. Fila ligera, sin `detalles`. Pide
 * `R-PRODUCCION-CM`.
 */
export const getCorteMangaPedidoSelector = async (
  params: CatalogSelectorParams,
): Promise<PaginatedListResponse<WorkOrderPedidoSelectorRow>> => {
  const response = await v1_api.get<PaginatedListResponse<WorkOrderPedidoSelectorRow>>(
    "/produccion/orden-corte-manga/onboarding/pedidos/",
    { params: toCatalogSelectorQuery(params) },
  );
  return response.data;
};

/**
 * Crea una orden de corte de manga
 * (`POST /produccion/orden-corte-manga/onboarding/`).
 *
 * Se usa la ruta `onboarding/` y NO el `POST /produccion/orden-corte-manga/` a
 * secas: comparten serializer y service —el mismo `OrdenCorteMangaService.save`
 * literal en ambas ramas del ViewSet—, pero el segundo responde `200` en vez
 * del `201` que corresponde a una creación (verificado en
 * `OrdenesCorteMangaViewSet.create`, que devuelve `status.HTTP_200_OK`; la
 * rama `onboarding` devuelve `status.HTTP_201_CREATED`). Misma decisión que en
 * reflejante.
 *
 * La respuesta trae la orden ya creada con el mismo shape del listado — de ahí
 * sale el `folio_ocm` REAL (el único válido para mostrarle al usuario, frente
 * al `folio_ocm_sugerido` aproximado del onboarding).
 *
 * Toda ruta de rechazo ocurre ANTES de `generate_ocm_folio` y el service es
 * `@transaction.atomic`: un error no consume folio ni deja renglones sueltos.
 */
export const createCorteMangaOrder = async (
  data: CreateCorteMangaOrderPayload,
): Promise<CorteMangaOrder> => {
  const response = await v1_api.post<CorteMangaOrder>(
    "/produccion/orden-corte-manga/onboarding/",
    data,
  );
  return response.data;
};

/**
 * Edición parcial de una orden de corte de manga
 * (`PATCH /produccion/orden-corte-manga/{id}/`, nucleo-erp #755): estatus y
 * observaciones (ver `UpdateCorteMangaOrderPayload`). Solo se
 * envían los campos que cambian.
 *
 * NO devuelve nada, a propósito: la respuesta es la de
 * `OrdenesCorteMangaEditarSerializer` (`id`, `folio_ocm`, estatus, prioridad,
 * `fecha_fin`, `observaciones`), no la forma del detalle ni la del listado.
 * Meterla en la caché con `setQueryData` dejaría la ficha sin `detalles`; para
 * refrescar se re-consulta (ver `useUpdateCorteMangaOrder`). Mismo criterio que
 * `updateEmbroideryOrder`.
 *
 * Una orden ya cancelada (`7`) responde `400` con el mensaje bajo la clave
 * `estatus_corte`, mande lo que mande el cuerpo.
 */
export const updateCorteMangaOrder = async (
  id: number,
  data: UpdateCorteMangaOrderPayload,
): Promise<void> => {
  await v1_api.patch(`/produccion/orden-corte-manga/${id}/`, data);
};

/**
 * Cancela la orden de corte de manga con motivo (`POST /produccion/orden-corte-manga/{id}/cancelar/`,
 * nucleo-erp#1355). El `PATCH` de estatus ya no cancela (responde `400`).
 */
export const cancelCorteMangaOrder = async (id: number, motivo: string): Promise<WorkOrderCancelResponse> => {
  const response = await v1_api.post<WorkOrderCancelResponse>(`/produccion/orden-corte-manga/${id}/cancelar/`, { motivo });
  return response.data;
};
