import { readServerTableState, writeServerTableQuery } from "@/src/utils/serverTableParams";
import {
  parseQualityTab,
  QUALITY_DEFAULT_TAB,
  QUALITY_TAB_PARAM,
  qualityInspectionsTable,
} from "../constants/qualityInspectionsTable";

/**
 * La vista de Calidad (pestaña, y filtros, búsqueda, orden y página del
 * historial) viaja en la URL del pedido dentro de UN solo parámetro (`lista`),
 * para que "Volver a Calidad" regrese a ella. Mismo patrón que
 * `receiptsListQuery`: nunca se copia la query cruda a un `href`. Se lee con la
 * definición de la tabla, que descarta lo que no reconoce, y se vuelve a
 * escribir. Sin nada válido queda `/wms/quality-inspections`.
 */
export const QUALITY_LIST_PATH = "/wms/quality-inspections";
export const QUALITY_LIST_PARAM = "lista";

/** Query de la vista, o valor CRUDO de `lista` → query validada, sin los valores por defecto. */
export const readQualityListParam = (raw: string | string[] | undefined): string => {
  const source = new URLSearchParams((Array.isArray(raw) ? raw[0] : raw) ?? "");
  const query = new URLSearchParams();
  const tab = parseQualityTab(source.get(QUALITY_TAB_PARAM));
  if (tab !== QUALITY_DEFAULT_TAB) query.set(QUALITY_TAB_PARAM, tab);
  return writeServerTableQuery(
    qualityInspectionsTable,
    readServerTableState(qualityInspectionsTable, (param) => source.get(param)),
    query,
  ).toString();
};

/** `listQuery` debe venir de `readQualityListParam`. */
export const qualityListHref = (listQuery: string): string =>
  listQuery ? `${QUALITY_LIST_PATH}?${listQuery}` : QUALITY_LIST_PATH;
