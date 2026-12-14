import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getSupplierReturn } from "../services/actions";
import { supplierReturnDetailQueryKey } from "../constants/supplierReturns";
import type { SupplierReturn } from "../interfaces/supplier-return.interface";

/**
 * Detalle de UNA devolución (`GET /compras/devoluciones-proveedor/{id}/`), por
 * id: lo abren el listado y la bitácora. `0` = sin selección (consulta
 * apagada).
 *
 * El 404 (otra empresa o inexistente) es DEFINITIVO: no se reintenta ni
 * conserva lo cargado, y se expone como `isNotFound`. El 403 (sin
 * `R-WMS-RECEPCIONES`) ya no lo es (EC-1101): es un error de carga como los
 * demás, para que el diálogo muestre su motivo (`error` solo existe en
 * `isInitialError`). La llave cuelga de `["supplier-returns"]`, así que el alta
 * y la cancelación, que invalidan ese prefijo, también la releen.
 *
 * Ningún 4xx se reintenta solo (`retryUnlessClientError`): el 403 tampoco. Red,
 * 5xx, 408 y 429 conservan el reintento global, y el diálogo ofrece
 * "Reintentar" con el mismo criterio (`isRetryableLoadError`).
 */
export const useSupplierReturnDetail = (id: number) => {
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, refetch } =
    useGuardedQuery<SupplierReturn>(
      {
        queryKey: supplierReturnDetailQueryKey(id),
        queryFn: () => getSupplierReturn(id),
        enabled: id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "supplier-return-detail-refetch-error",
        errorMessage: "No se pudo actualizar la devolución. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );
  return { data, isLoading, isFetching, isInitialError, isNotFound: isDefinitiveError, error, refetch };
};
