import { v1_api } from "@/src/api/v1.api";
import type {
  ConsumoPorTalla,
  ConsumoPorTallaPatchPayload,
  NextCatalogProductCode,
  SampleProductionVariant,
  SampleSkuOnboardingPayload,
  SpecialOrderDetail,
  SpecialOrderListItem,
} from "../interfaces/special-order.interface";
import { buildAltaCatalogoPayload } from "../utils/catalogAlta";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";

/**
 * Una página de pedidos especiales en MODO SERVIDOR
 * (`GET /produccion/pedidos-especiales/`, EC-1047): filtros, búsqueda, orden,
 * `completo` de la pestaña y `limit`/`offset`, ya armados por
 * `specialOrderListRequest`. Acotado por la empresa del usuario.
 */
export const getSpecialOrdersPage = async (
  params: Readonly<Record<string, string | number>>,
): Promise<PaginatedListResponse<SpecialOrderListItem>> => {
  const response = await v1_api.get<PaginatedListResponse<SpecialOrderListItem>>(
    "/produccion/pedidos-especiales/",
    { params },
  );
  return response.data;
};

/** `resumen/` (EC-1046) con los filtros del listado salvo `completo`. */
export interface SpecialOrdersSummary {
  pedidos: number;
  en_proceso: number;
  completos: number;
  atrasados: number;
}

export const getSpecialOrdersSummary = async (
  params: Readonly<Record<string, string>>,
): Promise<SpecialOrdersSummary> => {
  const response = await v1_api.get<SpecialOrdersSummary>("/produccion/pedidos-especiales/resumen/", {
    params,
  });
  return response.data;
};

/**
 * `clientes/` (EC-1063): nombres de cliente distintos con los mismos filtros del
 * listado salvo el propio cliente, buscados por nombre (`search`) y con tope;
 * `truncado` dice si hay más.
 */
export const getSpecialOrderClientes = async (
  params: Readonly<Record<string, string | number>>,
): Promise<{ clientes: string[]; truncado: boolean }> => {
  const response = await v1_api.get<{ clientes: string[]; truncado: boolean }>(
    "/produccion/pedidos-especiales/clientes/",
    { params },
  );
  return response.data;
};

/**
 * Detalle de UN pedido especial (`GET /produccion/pedidos-especiales/{id}/`),
 * con sus líneas de muestra. Un id de otra empresa o inexistente responde
 * `404`.
 */
export const getSpecialOrderDetail = async (
  id: number,
): Promise<SpecialOrderDetail> => {
  const response = await v1_api.get<SpecialOrderDetail>(
    `/produccion/pedidos-especiales/${id}/`,
  );
  return response.data;
};

/**
 * Alta de SKU de producción + lista de materiales de UNA línea de muestra
 * (`POST /produccion/pedidos-especiales/{id}/variante-onboarding/`). Crea una
 * variante por talla con cantidad y responde `201` con el arreglo de variantes.
 */
export const createSampleSkuOnboarding = async (
  pedidoId: number,
  payload: SampleSkuOnboardingPayload,
): Promise<SampleProductionVariant[]> => {
  const response = await v1_api.post<SampleProductionVariant[]>(
    `/produccion/pedidos-especiales/${pedidoId}/variante-onboarding/`,
    payload,
  );
  return response.data;
};

/**
 * Alta en catálogo de los SKU de producción que UNA línea ya tiene
 * (`POST /produccion/pedidos-especiales/{id}/alta-catalogo/`). Es parcial por
 * talla: da de alta las variantes con `aplica_catalogo = false` y, si la línea
 * ya tenía un producto de catálogo, las cuelga de él. Responde `201` SOLO con
 * las variantes de esta llamada; un segundo envío sin pendientes responde
 * `400` en `pedido_detalle_id`.
 *
 * `categoriaProductoId` solo para una línea SIN categoría: se guarda en la
 * línea (ver `AltaCatalogoPayload`). Sin ella, esa línea responde `400` en
 * `alta_catalogo`.
 */
export const altaCatalogoLinea = async (
  pedidoId: number,
  pedidoDetalleId: number,
  categoriaProductoId?: number,
): Promise<SampleProductionVariant[]> => {
  const response = await v1_api.post<SampleProductionVariant[]>(
    `/produccion/pedidos-especiales/${pedidoId}/alta-catalogo/`,
    buildAltaCatalogoPayload(pedidoDetalleId, categoriaProductoId),
  );
  return response.data;
};

/**
 * Código que tendría el producto de catálogo creado con `alta_catalogo`
 * (`GET /catalogo/producto/siguiente-codigo/?categoria_producto=`). Es una
 * vista previa: el backend NO lo reserva y recalcula el real al crear, así que
 * puede cambiar si otra alta en la misma categoría llega antes. Una categoría
 * de otra empresa o inexistente responde `400` en `categoria_producto`.
 */
export const getNextCatalogProductCode = async (
  categoriaProductoId: number,
): Promise<NextCatalogProductCode> => {
  const response = await v1_api.get<NextCatalogProductCode>(
    "/catalogo/producto/siguiente-codigo/",
    { params: { categoria_producto: categoriaProductoId } },
  );
  return response.data;
};

/**
 * Matriz material × talla de UNA línea que ya tiene SKU
 * (`GET /produccion/pedidos-especiales/{id}/consumo-por-talla/?pedido_detalle_id=`,
 * nucleo-erp#1894). Lee el BOM vigente de cada talla. Mismos códigos de lectura
 * que el detalle; una línea que no es especial de ese pedido responde `400` en
 * `pedido_detalle_id`.
 */
export const getConsumoPorTalla = async (
  pedidoId: number,
  pedidoDetalleId: number,
): Promise<ConsumoPorTalla> => {
  const response = await v1_api.get<ConsumoPorTalla>(
    `/produccion/pedidos-especiales/${pedidoId}/consumo-por-talla/`,
    { params: { pedido_detalle_id: pedidoDetalleId } },
  );
  return response.data;
};

/**
 * Corrige el consumo por talla de una línea con SKU (`PATCH` del mismo
 * endpoint). Responde `200` con la matriz ya corregida y recalcula la
 * pre-orden. Con cualquier error no cambia nada. Mismo gate que el alta
 * (Producción, admin de empresa o superusuario): si no, `400 {"permiso"}`.
 */
export const patchConsumoPorTalla = async (
  pedidoId: number,
  payload: ConsumoPorTallaPatchPayload,
): Promise<ConsumoPorTalla> => {
  const response = await v1_api.patch<ConsumoPorTalla>(
    `/produccion/pedidos-especiales/${pedidoId}/consumo-por-talla/`,
    payload,
  );
  return response.data;
};
