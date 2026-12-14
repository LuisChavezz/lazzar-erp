import { useQueryClient, type QueryKey } from "@tanstack/react-query";

/**
 * El error que dejó una consulta en estado DEFINITIVO (`isDefinitiveError` de
 * `useGuardedQuery`), o `null`. `useGuardedQuery` solo expone `error` en una
 * carga inicial fallida; con un error definitivo lo devuelve en `null`, aunque
 * la caché lo conserva (`state.error` hasta la siguiente respuesta exitosa).
 * Sirve a un detalle que trata el 403 como definitivo (vacía el cuerpo y quita
 * las acciones) pero quiere mostrar el motivo del backend (EC-1101).
 *
 * `errorUpdatedAt` va como argumento a propósito: identifica cada fallo, así
 * que el React Compiler relee la caché cuando llega otro error, en vez de
 * memoizar la primera lectura con solo `queryKey` como dependencia.
 *
 * Si el error vigente es OTRO (un 5xx tras el definitivo, que `useGuardedQuery`
 * sigue tratando como definitivo), devuelve ese: el llamador decide con el
 * estado del error (p. ej. `isForbiddenError`) qué texto muestra.
 */
export const useDefinitiveQueryError = (
  queryKey: QueryKey,
  isDefinitive: boolean,
  errorUpdatedAt: number,
): unknown => {
  const queryClient = useQueryClient();
  if (!isDefinitive || errorUpdatedAt === 0) return null;
  return queryClient.getQueryState(queryKey)?.error ?? null;
};
