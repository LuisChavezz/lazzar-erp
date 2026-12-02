import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getAccountingCustomers } from "../services/actions";
import type { AccountingCustomer } from "../interfaces/accounting-customer.interface";

/**
 * Clientes de contabilidad para los SELECTORES (el de Cobros), activos (por
 * defecto) o dados de baja (`activo: false`). La llave lleva `activo`
 * (`["accounting-customers", activo]`) y las invalidaciones por la raíz
 * `["accounting-customers"]` (emitir y cancelar facturas) alcanzan a todas sus
 * vistas, también al listado (`useAccountingCustomerList`).
 *
 * No expone el `isError` crudo: `isInitialError` solo es `true` si la vista
 * pedida nunca cargó; un refetch fallido con datos en caché conserva lo cargado
 * y avisa por toast (`useGuardedQuery`). `error` sigue la misma regla.
 *
 * `enabled: false` no dispara la consulta: lo usa quien lee este catálogo desde
 * OTRA sección sin el permiso de esta (lectura jerárquica, EC-734).
 */
export const useAccountingCustomers = ({
  activo = true,
  enabled = true,
}: { activo?: boolean; enabled?: boolean } = {}) => {
  const { data, hasLoaded, isLoading, isInitialError, error, refetch, isFetching } =
    useGuardedQuery(
      {
        queryKey: ["accounting-customers", activo],
        queryFn: () => getAccountingCustomers({ activo }),
        enabled,
      },
      { toastId: "accounting-customers-refetch-error" },
    );

  return {
    customers: data ?? [],
    hasLoaded,
    isLoading,
    isInitialError,
    error,
    refetch,
    isFetching,
  };
};

/**
 * Listado de la pestaña Clientes (EC-1011): `params` ya resuelto por
 * `accountingCustomerListParams` (`{}` = activos, `{ activo: false }` = bajas),
 * con la llave `["accounting-customers", "list", params]`.
 *
 * Mientras llega la otra vista se conservan las filas de la anterior, con
 * `isPlaceholderData` en `true` y `hasLoaded` en `false`: esas filas NO son las
 * de la vista vigente. Un 4xx no se reintenta.
 */
export const useAccountingCustomerList = (params: { activo?: false }) => {
  const {
    data,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useGuardedQuery<AccountingCustomer[]>(
    {
      queryKey: ["accounting-customers", "list", params],
      queryFn: () => getAccountingCustomers({ activo: params.activo !== false }),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
    },
    { toastId: "accounting-customers-list-refetch-error" },
  );

  return {
    customers: data ?? [],
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  };
};
