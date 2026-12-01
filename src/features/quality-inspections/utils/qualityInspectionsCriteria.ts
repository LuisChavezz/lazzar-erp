import { pedidoProveedorApiParams } from "@/src/features/receipts/utils/receiptsApiParams";
import {
  SERVER_LIST_EXPORT_PAGE_SIZE,
  fetchAllServerListRows,
  type PaginatedListResponse,
  type ServerListAdapter,
} from "@/src/utils/serverListAdapters";
import { readServerTableState, toServerTableCriteria } from "@/src/utils/serverTableParams";
import { qualityInspectionsTable } from "../constants/qualityInspectionsTable";
import type { QualityInspection } from "../interfaces/quality-inspection.interface";

/** Filtros, búsqueda y orden de "Inspeccionadas" en esa URL, ya validados. */
const readCriteria = (query: Pick<URLSearchParams, "get">) =>
  toServerTableCriteria(
    qualityInspectionsTable,
    readServerTableState(qualityInspectionsTable, (key) => query.get(key)),
  );

/** Lo que recibe `filtros/` con esa URL: los filtros y la búsqueda, sin el orden ni la página. */
export const qualityFiltrosParams = (query: Pick<URLSearchParams, "get">) => {
  const params = pedidoProveedorApiParams(readCriteria(query));
  delete params.ordering;
  return params;
};

/** Tope por página al exportar con el orden por pedido, que en el backend cuesta más por fila. */
export const QUALITY_EXPORT_PEDIDO_PAGE_SIZE = 200;

/**
 * TODAS las inspecciones de esa URL (filtros, búsqueda y orden), para exportar.
 * Es `fetchAllRows` de `useServerTable`, que siempre pide páginas de 500, con
 * páginas más chicas al ordenar por `pedido_folio`.
 */
export const fetchAllQualityInspections = (
  query: Pick<URLSearchParams, "get">,
  queryFn: (params: Record<string, string | number>) => Promise<PaginatedListResponse<QualityInspection>>,
  adapter: ServerListAdapter<PaginatedListResponse<QualityInspection>, QualityInspection>,
) => {
  const criteria = readCriteria(query);
  const sortsByPedido = /^-?pedido_folio(,|$)/.test(criteria.ordering ?? "");
  return fetchAllServerListRows({
    queryFn,
    adapter,
    criteria,
    pageSize: sortsByPedido ? QUALITY_EXPORT_PEDIDO_PAGE_SIZE : SERVER_LIST_EXPORT_PAGE_SIZE,
  });
};
