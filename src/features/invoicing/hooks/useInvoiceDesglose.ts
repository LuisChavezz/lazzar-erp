import { useState } from "react";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { readFailedAfterMount } from "@/src/utils/documentSelection";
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
 * pide datos frescos (`staleTime: 0` + `refetchOnMount: "always"`), mismo
 * criterio que `useInvoiceOnboarding`. Un 404 no se reintenta: no va a
 * aparecer.
 *
 * Lectura fresca al ABRIR (como `CreditNoteInvoiceStep`, `readFailedAfterMount`):
 * si la de este montaje falla, `isOpeningReadError` es `true` aunque la caché
 * (`gcTime` de 60 s) tenga una copia, y la página muestra el error en vez de
 * esa copia; no hay toast. Una vez que una lectura de este montaje respondió
 * bien, un refetch fallido (las acciones de la factura y de sus notas de
 * crédito invalidan esta llave con la página abierta) conserva el desglose y
 * avisa por toast (`useGuardedQuery`). El `404` es definitivo
 * (`isDefinitiveError`): la factura no existe o es de otra empresa.
 */
export const useInvoiceDesglose = (id: number) => {
  // Id de la factura cuya lectura de ESTE montaje ya respondió bien.
  const [freshId, setFreshId] = useState<number | null>(null);
  const isFresh = freshId === id;
  const query = useGuardedQuery<InvoiceDesglose>(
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
      // Antes de la primera lectura buena el fallo lo pinta la página.
      silent: !isFresh,
    },
  );
  const readFailed = readFailedAfterMount(query);
  if (!isFresh && query.isFetchedAfterMount && query.data !== undefined && !readFailed) {
    setFreshId(id);
  }

  return { ...query, isOpeningReadError: !isFresh && readFailed };
};
