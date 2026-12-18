import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { defineServerTable } from "@/src/utils/serverTableParams";
import type { SatCodeOption } from "../interfaces/sat-code-option.interface";

/**
 * Contrato del listado de un catálogo SAT en Configuración (EC-1059), el mismo
 * en `GET /nucleo/sat/prod-serv/` y `GET /nucleo/sat/unidades/` (#1661):
 * - Sin filtros de columna: el endpoint no los tiene, y solo devuelve claves
 *   activas.
 * - `q`: subcadena en código o descripción, sin distinguir mayúsculas ni
 *   acentos (nucleo-erp#1833).
 * - `ordering`: código (único, el orden por defecto) o descripción. El backend
 *   ya desempata por código (nucleo-erp#1834); el `tiebreaker` lo hace explícito
 *   (`descripcion,codigo`), como en el resto de listas en modo servidor.
 * - Paginación `limit`/`offset` (tope 500 por página). Sin `limit` el endpoint
 *   devuelve el catálogo COMPLETO: el adaptador lo manda siempre.
 *
 * Cada vista la monta con su propio prefijo de URL (`withUrlPrefix`): varias
 * tablas en modo servidor comparten `/config`.
 */
export const satCodeTable = defineServerTable({
  filters: {},
  search: { param: "q" },
  ordering: {
    fields: ["codigo", "descripcion"],
    default: "codigo",
    tiebreaker: "codigo",
  },
});

// A nivel de módulo: referencia estable entre renders.
export const satCodeTableAdapter = limitOffsetAdapter<SatCodeOption>();
