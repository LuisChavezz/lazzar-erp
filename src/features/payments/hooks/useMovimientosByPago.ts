import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getMovimientosByPago } from "../services/actions";
import { MovimientoBancario } from "../interfaces/movimiento-bancario.interface";

/**
 * Movimientos bancarios ligados a UN pago.
 *
 * `pagoId` acepta `null` como centinela de "ningún detalle abierto" y la
 * consulta queda deshabilitada en ese caso: es un endpoint aparte del listado y
 * no debe dispararse mientras el diálogo esté cerrado. Mismo criterio de
 * centinela + `enabled` que `useBankAccountSummary` y `useCuentasPorPagar`.
 *
 * La clave incluye el id, así que cada pago cachea sus movimientos por separado
 * y cancelar (`pagoCancelAction`) puede invalidar exactamente el suyo.
 *
 * Se releen en cada apertura, igual que el pago (`pagoDetailOptions`): si no, un
 * pago cancelado en otra sesión saldría junto a su movimiento aún `Pendiente`.
 * Si esa relectura falla, se conservan los ya cargados y avisa un toast
 * (`useGuardedQuery`).
 */
export const useMovimientosByPago = (pagoId: number | null) => {
  const { data, isLoading, isInitialError, error } = useGuardedQuery<MovimientoBancario[]>(
    {
      queryKey: ["movimientos-por-pago", pagoId],
      queryFn: () => getMovimientosByPago(pagoId as number),
      enabled: pagoId !== null && pagoId > 0,
      staleTime: 0,
      refetchOnMount: "always",
    },
    { toastId: "movimientos-por-pago-refetch-error" },
  );

  return {
    movimientos: data ?? [],
    isLoading,
    isInitialError,
    error,
  };
};
