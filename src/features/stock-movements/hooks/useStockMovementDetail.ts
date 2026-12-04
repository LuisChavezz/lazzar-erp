import { isAxiosError } from "axios";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { STOCK_MOVEMENT_DETAIL_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { getFormalStockMovementDetail, getStockMovementDetail } from "../services/actions";
import type { StockMovementDetail } from "../interfaces/stock-movements.interface";

/**
 * `evento`: id del listado de movimientos (auditoría). `formal`: id del
 * movimiento real, el que mandan los `documentos` de OC, pedido, etc.
 */
export type StockMovementIdSource = "evento" | "formal";

/**
 * 404: el id no existe en el kardex (p. ej. el que manda una OC en
 * `documentos`, que no es el id del evento). Ni reintentar ni conservar una
 * copia anterior tiene sentido. Las dos fuentes responden 404 (la de evento,
 * desde nucleo-erp#1633; antes, 400).
 */
const isMovementNotFound = (error: unknown) => isAxiosError(error) && error.response?.status === 404;

/**
 * Detalle de un movimiento de inventario, para su diálogo (que solo recibe el
 * id). No expone el `isError` crudo (ver `useGuardedQuery`): cualquier
 * movimiento de stock invalida esta llave (`invalidateStockQueries`), y un
 * refetch fallido con el detalle pintado lo conserva y avisa por toast. El
 * 404 es definitivo (`isDefinitiveError`).
 */
export const useStockMovementDetail = (id: number, fuente: StockMovementIdSource = "evento") =>
  useGuardedQuery<StockMovementDetail>(
    {
      queryKey: [...STOCK_MOVEMENT_DETAIL_QUERY_KEY, fuente, id],
      queryFn: () => (fuente === "formal" ? getFormalStockMovementDetail(id) : getStockMovementDetail(id)),
      enabled: id > 0,
    },
    {
      toastId: "stock-movement-detail-refetch-error",
      errorMessage: "No se pudo actualizar el movimiento. Mostrando datos anteriores.",
      isDefinitiveError: isMovementNotFound,
    },
  );
