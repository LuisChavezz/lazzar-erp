import { isAxiosError } from "axios";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { STOCK_MOVEMENT_DETAIL_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { getStockMovementDetail } from "../services/actions";
import type { StockMovementDetail } from "../interfaces/stock-movements.interface";

/**
 * 404: el id no existe en el ledger, o es de otra empresa o sucursal. Ni
 * reintentar ni conservar una copia anterior tiene sentido.
 */
const isMovementNotFound = (error: unknown) => isAxiosError(error) && error.response?.status === 404;

/**
 * Detalle de un movimiento del ledger, para su diálogo (que solo recibe el id).
 * Desde EC-1038 el listado y los `documentos` (OC, pedido, bitácora) mandan el
 * mismo id, así que hay una sola fuente. No expone el `isError` crudo (ver `useGuardedQuery`): cualquier
 * movimiento de stock invalida esta llave (`invalidateStockQueries`), y un
 * refetch fallido con el detalle pintado lo conserva y avisa por toast. El
 * 404 es definitivo (`isDefinitiveError`).
 */
export const useStockMovementDetail = (id: number) =>
  useGuardedQuery<StockMovementDetail>(
    {
      queryKey: [...STOCK_MOVEMENT_DETAIL_QUERY_KEY, id],
      queryFn: () => getStockMovementDetail(id),
      enabled: id > 0,
    },
    {
      toastId: "stock-movement-detail-refetch-error",
      errorMessage: "No se pudo actualizar el movimiento. Mostrando datos anteriores.",
      isDefinitiveError: isMovementNotFound,
    },
  );
