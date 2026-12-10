import { v1_api } from "@/src/api/v1.api";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type { ServerTableRequest } from "@/src/utils/serverTableParams";
import type { SatCodeOption } from "../interfaces/sat-code-option.interface";

/** Parámetros de búsqueda de un catálogo SAT (`nucleo/sat/prod-serv/`, `nucleo/sat/unidades/`). */
export interface SatCodeSearchParams {
  q?: string;
  limit?: number;
  offset?: number;
}

/**
 * Un catálogo SAT de solo lectura (#1661): `?q=` busca en código o
 * descripción y `?limit=` pagina (`{count, next, previous, results}`, en
 * orden de código). Sin `limit` devuelve el catálogo completo: por eso la
 * búsqueda lo manda SIEMPRE. Solo trae claves activas; el retrieve también, así
 * que una clave dada de baja responde 404.
 */
export interface SatCodeCatalog {
  /** Ruta del recurso, con la diagonal final. */
  path: string;
  /** PK del catálogo en la respuesta (`id_sat_prodserv`, `id_sat_unidad`). */
  idField: string;
}

type SatCodeRow = Record<string, unknown> & { codigo: string; descripcion: string };

const toOption = (row: SatCodeRow, idField: string): SatCodeOption => ({
  id: Number(row[idField]),
  codigo: row.codigo,
  descripcion: row.descripcion,
});

export const searchSatCodes = async (
  { path, idField }: SatCodeCatalog,
  params: SatCodeSearchParams,
): Promise<PaginatedListResponse<SatCodeOption>> => {
  const { data } = await v1_api.get<PaginatedListResponse<SatCodeRow>>(path, {
    params: toCatalogSelectorQuery(params),
  });
  return { ...data, results: data.results.map((row) => toOption(row, idField)) };
};

/**
 * Una página del listado de Configuración (EC-1059): `params` ya trae `q`,
 * `ordering`, `limit` y `offset` tal como los arma `useServerTable`.
 */
export const getSatCodesPage = async (
  { path, idField }: SatCodeCatalog,
  params: ServerTableRequest,
): Promise<PaginatedListResponse<SatCodeOption>> => {
  const { data } = await v1_api.get<PaginatedListResponse<SatCodeRow>>(path, { params });
  return { ...data, results: data.results.map((row) => toOption(row, idField)) };
};

export const getSatCode = async (
  { path, idField }: SatCodeCatalog,
  id: number,
): Promise<SatCodeOption> => {
  const { data } = await v1_api.get<SatCodeRow>(`${path}${id}/`);
  return toOption(data, idField);
};
