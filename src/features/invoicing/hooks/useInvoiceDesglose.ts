import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessNotFound } from "@/src/utils/defaultQueryRetry";
import { getInvoiceDesglose } from "../services/actions";
import type { InvoiceDesglose } from "../interfaces/invoice-desglose.interface";

export const invoiceDesgloseQueryKey = (id: number) => ["invoice-desglose", id] as const;

/**
 * Desglose de una factura para su página de detalle.
 *
 * DESVIACIÓN DELIBERADA de los defaults de caché (staleTime 15 min): el
 * desglose incluye datos de OTRAS facturas del pedido (avance, parcialidades) y
 * de la cobranza, que cambian sin tocar esta factura. Cada entrada a la página
 * trae datos frescos (`staleTime: 0` + `refetchOnMount: "always"`), mismo
 * criterio que `useInvoiceOnboarding`. Un 404 no se reintenta: no va a
 * aparecer.
 *
 * No expone el `isError` crudo (ver `useGuardedQuery`): las acciones de la
 * factura y de sus notas de crédito invalidan esta llave con la página abierta,
 * y un refetch fallido conserva el desglose y avisa por toast. El `404` es
 * definitivo (`isDefinitiveError`): la factura no existe o es de otra empresa.
 */
export const useInvoiceDesglose = (id: number) =>
  useGuardedQuery<InvoiceDesglose>(
    {
      queryKey: invoiceDesgloseQueryKey(id),
      queryFn: () => getInvoiceDesglose(id),
      enabled: id > 0,
      staleTime: 0,
      gcTime: 60_000,
      refetchOnMount: "always",
      retry: retryUnlessNotFound,
    },
    {
      toastId: "invoice-desglose-refetch-error",
      errorMessage: "No se pudo actualizar la factura. Mostrando datos anteriores.",
      isDefinitiveError: isNotFoundError,
    },
  );
