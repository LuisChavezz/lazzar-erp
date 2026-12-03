import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getInvoiceDetail } from "../services/actions";
import type { Invoice } from "../interfaces/invoice.interface";

/**
 * Detalle de una factura (`GET /finanzas/facturas/{id}/`). Llave
 * `["invoice-detail", id]`.
 *
 * Mismo patrón que `usePackingDetail`/`useCorteMangaOrderDetail`: id nullable y
 * `enabled` que mantiene la consulta APAGADA sin un id válido. Trae el detalle
 * con `factura_detalles` hidratados, que el listado (`useInvoices`) no
 * incluye, así que los consumidores que solo tienen el id usan este hook en
 * vez de una
 * fila del listado.
 *
 * No expone el `isError` crudo (ver `useGuardedQuery`): la llave la comparte el
 * retrieve fresco (`useInvoiceRetrieveFresh`) y la invalidan las mutaciones de
 * facturas y notas de crédito; un refetch fallido conserva lo cargado y avisa
 * por toast.
 */
export const useInvoiceDetail = (id: number | null) => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<Invoice>(
      {
        queryKey: ["invoice-detail", id],
        queryFn: () => getInvoiceDetail(id as number),
        enabled: id !== null && id > 0,
      },
      { toastId: "invoice-detail-refetch-error" },
    );

  return { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch };
};
