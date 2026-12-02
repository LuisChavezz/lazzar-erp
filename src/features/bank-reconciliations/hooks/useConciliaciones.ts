import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getConciliaciones } from "../services/actions";
import type {
  ConciliacionBancaria,
  ConciliacionBancariaQueryParams,
} from "../interfaces/bank-reconciliation.interface";

/**
 * Raíz de la llave del recurso. Invalidar por este PREFIJO alcanza a todas las
 * vistas del recurso sin importar sus parámetros: la pantalla filtrada por
 * cuenta y periodo, y la consulta de solapamiento que el formulario hace antes
 * de preparar. Cualquier escritura de este módulo invalida por aquí.
 */
export const CONCILIACIONES_KEY_ROOT = ["conciliaciones-bancarias"] as const;

/**
 * Conciliaciones bancarias, filtradas EN EL SERVIDOR. Llave
 * `["conciliaciones-bancarias", "list", params]`.
 *
 * El periodo no se puede filtrar en memoria porque el backend resuelve el
 * SOLAPAMIENTO de rangos. `params` forma parte de la llave, así que las dos
 * vistas del recurso —la pantalla y la comprobación previa del formulario, que
 * piden rangos distintos— conviven sin pisarse.
 *
 * `enabled` deja no consultar mientras no haya cuenta y periodo: sin ellos la
 * petición traería todas las conciliaciones de la empresa.
 *
 * Va por `useGuardedQuery`: no expone el `isError` crudo. La pantalla usa
 * `isInitialError` (nunca cargó). La comprobación de solapamiento, que debe
 * fallar CERRADA ante cualquier error, usa `lastFetchFailed`: la ÚLTIMA lectura
 * de estos parámetros falló, aunque haya datos anteriores en caché.
 */
export const useConciliaciones = (
  params?: ConciliacionBancariaQueryParams,
  options?: { enabled?: boolean },
) => {
  const enabled = options?.enabled ?? true;

  const {
    data: queryData,
    dataUpdatedAt,
    errorUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useGuardedQuery<ConciliacionBancaria[]>(
    {
      queryKey: [...CONCILIACIONES_KEY_ROOT, "list", params ?? {}],
      queryFn: () => getConciliaciones(params),
      enabled,
      // Al cambiar de un filtro VÁLIDO a otro se mantienen las filas previas
      // (atenuadas) mientras llega la consulta nueva.
      //
      // SOLO con la consulta habilitada: TanStack Query v5 aplica
      // `placeholderData` a cualquier consulta en estado `pending`, esté o no
      // habilitada. Sin esta condición, al vaciar la cuenta o dejar un rango
      // inválido la pantalla seguía listando las conciliaciones del filtro
      // anterior.
      placeholderData: enabled ? keepPreviousData : undefined,
    },
    { toastId: "conciliaciones-bancarias-refetch-error" },
  );

  // Sin consulta vigente no hay filas: una consulta deshabilitada significa
  // "no hay un filtro válido que pedir", y cualquier dato que conserve la caché
  // bajo esa llave no describe lo que el usuario tiene seleccionado.
  const data = enabled ? queryData : undefined;

  return {
    conciliaciones: data ?? [],
    dataUpdatedAt: enabled ? dataUpdatedAt : 0,
    hasLoaded: enabled && hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError: enabled && isInitialError,
    // Un fallo posterior a la última respuesta buena de ESTA llave.
    lastFetchFailed: enabled && errorUpdatedAt > dataUpdatedAt,
    error,
    refetch,
  };
};
