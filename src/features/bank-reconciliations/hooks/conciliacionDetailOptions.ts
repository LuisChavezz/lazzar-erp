import { queryOptions } from "@tanstack/react-query";
import { getConciliacion } from "../services/actions";

/** Raíz de la llave del detalle. Fuera de `["conciliaciones-bancarias"]`, el prefijo de las listas. */
export const CONCILIACION_DETAIL_KEY_ROOT = [
  "conciliacion-bancaria-detail",
] as const;

/** Llave del detalle de una conciliación. */
export const conciliacionDetailKey = (id: number | null) =>
  [...CONCILIACION_DETAIL_KEY_ROOT, id] as const;

/**
 * Una conciliación por id, para el diálogo de detalle del listado
 * (`useDialogRecord`). Mismo molde que `polizaDetailOptions`:
 *
 * - Llave propia, NO bajo `["conciliaciones-bancarias"]`: esas escrituras
 *   (`setQueriesData` por la raíz) esperan arreglos. Cerrar y cancelar
 *   invalidan esta llave.
 * - Datos frescos en cada apertura (`staleTime: 0` + `refetchOnMount:
 *   "always"`); `gcTime: 0` suelta la caché al cerrar.
 *
 * `id` en `null` mantiene la consulta apagada.
 */
export const conciliacionDetailOptions = (id: number | null) =>
  queryOptions({
    queryKey: conciliacionDetailKey(id),
    queryFn: () => getConciliacion(id as number),
    enabled: id !== null && id > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });
