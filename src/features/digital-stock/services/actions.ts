import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  StockDigitalDetalle,
  StockDigitalFila,
} from "../interfaces/digital-stock.interface";

/**
 * Página del stock digital (`?page=&page_size=` → `{count, next, previous,
 * results}`). Los filtros llegan ya validados desde `useServerTable`. Con
 * `signal`, una búsqueda que quedó vieja se cancela en vez de esperar su respuesta.
 */
export const getDigitalStockPage = async (
  params: Record<string, string | number>,
  signal?: AbortSignal,
): Promise<PaginatedListResponse<StockDigitalFila>> => {
  const { data } = await v1_api.get<PaginatedListResponse<StockDigitalFila>>(
    "/ventas/stock-digital/",
    { params, signal },
  );
  return data;
};

/**
 * Detalle de un SKU: totales, existencia por ALM-00, pedidos que lo
 * comprometen y OP/OC por llegar. Con `sucursal`, solo los de esa sucursal
 * (las mismas cifras que la fila del listado filtrado). 404 si la variante no
 * es de la empresa.
 */
export const getDigitalStockDetail = async (
  varianteId: number,
  sucursal?: number,
): Promise<StockDigitalDetalle> => {
  const { data } = await v1_api.get<StockDigitalDetalle>(`/ventas/stock-digital/${varianteId}/`, {
    params: sucursal === undefined ? undefined : { sucursal },
  });
  return data;
};
