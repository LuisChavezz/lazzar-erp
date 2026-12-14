import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useDefinitiveQueryError } from "@/src/hooks/useDefinitiveQueryError";
import { isNotFoundOrForbiddenError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getSupplierReturn } from "../services/actions";
import { supplierReturnDetailQueryKey } from "../constants/supplierReturns";
import type { SupplierReturn } from "../interfaces/supplier-return.interface";

/**
 * Detalle de UNA devolución (`GET /compras/devoluciones-proveedor/{id}/`), por
 * id: lo abren el listado y la bitácora. `0` = sin selección (consulta
 * apagada).
 *
 * El 404 (otra empresa o inexistente) y el 403 (sin `R-WMS-RECEPCIONES`) son
 * DEFINITIVOS: no se reintentan ni conservan lo cargado (un permiso perdido a
 * media sesión vacía el cuerpo y quita "Cancelar"), y se exponen como
 * `isNotFound`. `definitiveError` trae ese error de la caché
 * (`useDefinitiveQueryError`) para que el diálogo muestre el motivo del 403
 * (EC-1101). La llave cuelga de `["supplier-returns"]`, así que el alta y la
 * cancelación, que invalidan ese prefijo, también la releen.
 *
 * Ningún otro 4xx se reintenta solo (`retryUnlessClientError`). Red, 5xx, 408 y
 * 429 conservan el reintento global, y el diálogo ofrece "Reintentar" con el
 * mismo criterio (`isRetryableLoadError`).
 */
export const useSupplierReturnDetail = (id: number) => {
  const queryKey = supplierReturnDetailQueryKey(id);
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, errorUpdatedAt, refetch } =
    useGuardedQuery<SupplierReturn>(
      {
        queryKey,
        queryFn: () => getSupplierReturn(id),
        enabled: id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "supplier-return-detail-refetch-error",
        errorMessage: "No se pudo actualizar la devolución. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundOrForbiddenError,
      },
    );
  const definitiveError = useDefinitiveQueryError(queryKey, isDefinitiveError, errorUpdatedAt);
  return {
    data,
    isLoading,
    isFetching,
    isInitialError,
    isNotFound: isDefinitiveError,
    /** El 403/404 que dejó la consulta en `isNotFound` (o `null`). */
    definitiveError,
    error,
    refetch,
  };
};
