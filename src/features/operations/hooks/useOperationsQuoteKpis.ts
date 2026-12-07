"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isForbiddenError } from "@/src/utils/drfWriteErrors";
import type { QuoteKpis } from "@/src/features/quotes/interfaces/quote-list.interface";
import { getOperationsQuoteKpis } from "../services/actions";
import { operationsQuotesQueryKey } from "./useOperationsQuotes";

/**
 * Cuelga de `["operations-quotes"]` a propósito: todas las acciones de Mesa de
 * Control (autorizar, rechazar, aceptar y rechazar cambios), el envío a
 * revisión y las notificaciones de cotizaciones invalidan ese prefijo, así que
 * los indicadores se refrescan con la bandeja sin que ninguna mutación los
 * conozca. Las escrituras de la bandeja (`setQueryData`) usan la llave exacta y
 * no los tocan.
 */
export const operationsQuoteKpisQueryKey = [...operationsQuotesQueryKey, "kpis"] as const;

const KPIS_REFETCH_ERROR = "No se pudieron actualizar los indicadores. Se muestran los datos anteriores.";

/**
 * `mesa-control/kpis/` sin filtros: conteo e importe por moneda de los cinco
 * estatus en el alcance de Mesa de Control (EC-1043). Un 403 es definitivo (no
 * se reintenta y se expone aparte en `isDefinitiveError`); cualquier otro fallo
 * antes de la primera carga es `isInitialError`, y un refetch fallido conserva
 * los datos y avisa por toast (`useGuardedQuery`).
 */
export const useOperationsQuoteKpis = () => {
  const { data, isLoading, isInitialError, isDefinitiveError, refetch, isFetching } = useGuardedQuery<QuoteKpis>(
    {
      queryKey: operationsQuoteKpisQueryKey,
      queryFn: () => getOperationsQuoteKpis(),
    },
    {
      toastId: "operations-quote-kpis-refetch-error",
      errorMessage: KPIS_REFETCH_ERROR,
      isDefinitiveError: isForbiddenError,
    },
  );

  return { data, isLoading, isInitialError, isDefinitiveError, refetch, isFetching };
};
