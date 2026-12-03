import { useState } from "react";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { readFailedAfterMount } from "@/src/utils/documentSelection";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { getInvoiceOnboarding } from "../services/actions";
import type { InvoiceOnboardingData } from "../interfaces/invoice-onboarding.interface";

export const invoiceOnboardingQueryKey = (pedidoId: number) =>
  ["invoice-onboarding", pedidoId] as const;

/**
 * Piezas por talla de un pedido para facturar (Paso 2 de "Nueva Factura").
 *
 * DESVIACIÓN DELIBERADA de los defaults de caché (staleTime 15 min), mismo
 * criterio que `usePickingOnboarding`: lo pendiente puede bajar entre que se
 * carga el paso y se envía (otra pestaña u otro usuario factura las mismas
 * piezas), así que cada entrada al Paso 2 recarga datos frescos
 * (`staleTime: 0` + `refetchOnMount: "always"`) y la caché se suelta pronto.
 * Ante un `400` de "solicitadas > pendientes" el paso además relee los datos
 * (`useStaleDataReload`, que bloquea el envío hasta que esa lectura llega).
 *
 * Lectura fresca al ABRIR (como `CreditNoteInvoiceStep`, `readFailedAfterMount`):
 * si la de este montaje falla, `isOpeningReadError` es `true` aunque la caché
 * (`gcTime` de 30 s) tenga una copia, y el paso muestra el error en vez de
 * ofrecer pendientes viejos; no hay toast. Una vez que una lectura de este
 * montaje respondió bien, no expone el `isError` crudo (ver `useGuardedQuery`):
 * con `staleTime: 0`, TanStack relee al reconectar con el paso abierto, y un
 * refetch fallido conserva la captura y avisa por toast en vez de cambiarla
 * por el error. Un `404` es definitivo (`isNotFound`): el pedido no existe o
 * es de otra empresa.
 */
export const useInvoiceOnboarding = (
  pedidoId: number,
  /** `silent`: sin toast de refetch fallido (p. ej. durante la recarga tras datos viejos). */
  { silent = false }: { silent?: boolean } = {},
) => {
  // Pedido cuya lectura de ESTE montaje ya respondió bien.
  const [freshId, setFreshId] = useState<number | null>(null);
  const isFresh = freshId === pedidoId;
  const query = useGuardedQuery<InvoiceOnboardingData>(
    {
      queryKey: invoiceOnboardingQueryKey(pedidoId),
      queryFn: () => getInvoiceOnboarding(pedidoId),
      enabled: pedidoId > 0,
      staleTime: 0,
      gcTime: 30_000,
      refetchOnMount: "always",
    },
    {
      toastId: "invoice-onboarding-refetch-error",
      errorMessage: "No se pudieron actualizar las piezas del pedido. Mostrando datos anteriores.",
      isDefinitiveError: isNotFoundError,
      // Antes de la primera lectura buena el fallo lo pinta el paso.
      silent: !isFresh || silent,
    },
  );
  const readFailed = readFailedAfterMount(query);
  if (!isFresh && query.isFetchedAfterMount && query.data !== undefined && !readFailed) {
    setFreshId(pedidoId);
  }

  return {
    data: query.data,
    /** Última respuesta exitosa: la recarga tras datos viejos la compara. */
    dataUpdatedAt: query.dataUpdatedAt,
    isLoading: query.isLoading,
    isInitialError: query.isInitialError,
    isNotFound: query.isDefinitiveError,
    /** Falló la lectura de este montaje y ninguna respondió bien después. */
    isOpeningReadError: !isFresh && readFailed,
    error: query.error,
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
};
