import { useQuery } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useHasLoadedQuery } from "@/src/hooks/useHasLoadedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getBankAccounts } from "../services/actions";
import { CuentaBancaria } from "../interfaces/bank-account.interface";

/**
 * Raíz de las llaves de cuentas bancarias. Toda escritura invalida por este
 * PREFIJO (también Cobros, Pagos y la cancelación de movimientos) y el
 * optimista de activar/desactivar escribe en cada variante bajo él: el selector
 * (`["bank-accounts"]`) y el listado (`BANK_ACCOUNTS_LIST_KEY`). El resumen
 * (`["bank-account-summary", id]`) es otra raíz.
 */
export const BANK_ACCOUNTS_KEY_ROOT = ["bank-accounts"] as const;

/** Llave del listado de la pestaña Cuentas bancarias (EC-1011). */
export const BANK_ACCOUNTS_LIST_KEY = ["bank-accounts", "list"] as const;

/**
 * Cuentas bancarias para los SELECTORES de otros módulos (Cobros, Pagos,
 * Conciliaciones). Conserva su llave `["bank-accounts"]`; el listado de la
 * pestaña usa `useBankAccountList`.
 *
 * `enabled: false` no dispara la consulta: lo usa quien lee el catálogo desde
 * OTRA sección sin `R-CONTABILIDAD` (lectura jerárquica, EC-734).
 */
export const useBankAccounts = ({ enabled = true }: { enabled?: boolean } = {}) => {
  const { data, isLoading, isError, errorUpdatedAt, error, refetch, isFetching } = useQuery<
    CuentaBancaria[]
  >({
    queryKey: BANK_ACCOUNTS_KEY_ROOT,
    queryFn: getBankAccounts,
    enabled,
  });

  const { hasLoaded } = useHasLoadedQuery({
    data,
    isError,
    errorUpdatedAt,
    toastId: "bank-accounts-refetch-error",
  });

  return {
    bankAccounts: data ?? [],
    hasLoaded,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  };
};

/**
 * Listado de la pestaña Cuentas bancarias (EC-1011): todas las cuentas, SIN
 * parámetros. Los filtros de estatus, banco y moneda son de encabezado y se
 * aplican en memoria (decisión de EC-1011, como Pagos). Un 4xx no se
 * reintenta. No expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const useBankAccountList = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<CuentaBancaria[]>(
      {
        queryKey: BANK_ACCOUNTS_LIST_KEY,
        queryFn: () => getBankAccounts(),
        retry: retryUnlessClientError,
      },
      { toastId: "bank-accounts-list-refetch-error" },
    );

  return {
    bankAccounts: data ?? [],
    hasLoaded,
    isLoading,
    isFetching,
    isInitialError,
    error,
    refetch,
  };
};
