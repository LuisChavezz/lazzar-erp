import { useQuery } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useHasLoadedQuery } from "@/src/hooks/useHasLoadedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getBanks } from "../services/actions";
import { Banco } from "../interfaces/bank.interface";

/**
 * Raíz de las llaves del catálogo de bancos. Toda escritura invalida por este
 * PREFIJO y el optimista de activar/desactivar escribe en cada variante bajo él:
 * el selector (`["banks"]`) y el listado (`BANKS_LIST_KEY`).
 */
export const BANKS_KEY_ROOT = ["banks"] as const;

/** Llave del listado de la pestaña Bancos (EC-1011). */
export const BANKS_LIST_KEY = ["banks", "list"] as const;

/**
 * Catálogo de bancos para los SELECTORES de otros módulos (el alta de cuenta
 * bancaria). Conserva su llave `["banks"]`; el listado usa `useBankList`.
 */
export const useBanks = () => {
  const { data, isLoading, isError, errorUpdatedAt, error, refetch, isFetching } = useQuery<Banco[]>({
    queryKey: BANKS_KEY_ROOT,
    queryFn: getBanks,
  });

  const { hasLoaded } = useHasLoadedQuery({
    data,
    isError,
    errorUpdatedAt,
    toastId: "banks-refetch-error",
  });

  return {
    banks: data ?? [],
    hasLoaded,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  };
};

/**
 * Listado de la pestaña Bancos (EC-1011). El endpoint devuelve un arreglo plano
 * y el único filtro útil (`activo`) es de encabezado, en memoria (decisión de
 * EC-1011), así que la petición va SIN parámetros. Un 4xx no se reintenta. No
 * expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const useBankList = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<Banco[]>(
      {
        queryKey: BANKS_LIST_KEY,
        queryFn: () => getBanks(),
        retry: retryUnlessClientError,
      },
      { toastId: "banks-list-refetch-error" },
    );

  return {
    banks: data ?? [],
    hasLoaded,
    isLoading,
    isFetching,
    isInitialError,
    error,
    refetch,
  };
};
