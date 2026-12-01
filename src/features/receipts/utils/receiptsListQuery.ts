import { readServerTableState, writeServerTableQuery } from "@/src/utils/serverTableParams";
import {
  parseReceiptTab,
  RECEIPT_DEFAULT_TAB,
  RECEIPT_TAB_PARAM,
  RECEIPT_TABLES,
  RECEIPT_TABS,
} from "../constants/receiptsTables";

/**
 * El estado de Recepciones de WMS (pestaña, y filtros, búsqueda, orden y página
 * de cada tabla) viaja en la URL del pedido dentro de UN solo parámetro
 * (`lista`), para que "Volver a Recepciones" regrese a la misma vista. Mismo
 * patrón que `opportunityListQuery`:
 *
 *   /wms/receipts?tab=completas&co_page=2
 *     → /orders/98?from=receipts&lista=tab%3Dcompletas%26co_page%3D2
 *     → "Volver" → /wms/receipts?tab=completas&co_page=2
 *
 * Nunca se copia la query cruda a un `href`: se lee con las definiciones de las
 * tablas, que validan cada valor y descartan lo que no reconocen, y se vuelve a
 * escribir. La ruta es fija; sin nada válido queda `/wms/receipts`.
 */
export const RECEIPTS_LIST_PATH = "/wms/receipts";
export const RECEIPTS_LIST_PARAM = "lista";

/**
 * Query de la lista, o valor CRUDO del parámetro `lista` → query validada, sin
 * los valores por defecto.
 */
export const readReceiptsListParam = (raw: string | string[] | undefined): string => {
  const source = new URLSearchParams((Array.isArray(raw) ? raw[0] : raw) ?? "");
  let query = new URLSearchParams();
  const tab = parseReceiptTab(source.get(RECEIPT_TAB_PARAM));
  if (tab !== RECEIPT_DEFAULT_TAB) query.set(RECEIPT_TAB_PARAM, tab);
  for (const key of RECEIPT_TABS) {
    const table = RECEIPT_TABLES[key];
    query = writeServerTableQuery(table, readServerTableState(table, (param) => source.get(param)), query);
  }
  return query.toString();
};

/** `listQuery` debe venir de `readReceiptsListParam`. */
export const receiptsListHref = (listQuery: string): string =>
  listQuery ? `${RECEIPTS_LIST_PATH}?${listQuery}` : RECEIPTS_LIST_PATH;
