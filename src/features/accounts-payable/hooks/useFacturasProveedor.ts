import { useQuery } from "@tanstack/react-query";
// Fetcher ÚNICO del endpoint, en el módulo dueño de las facturas de proveedor.
import { getSupplierInvoices } from "@/src/features/supplier-invoices/services/actions";
import type {
  FacturaProveedor,
  FacturaProveedorQueryParams,
} from "../interfaces/factura-proveedor.interface";

/**
 * useFacturasProveedor
 *
 * Facturas de proveedor para el Paso 1 del alta manual de CxP
 * (`GET /finanzas/facturas-proveedor/`).
 *
 * La consulta queda DESHABILITADA mientras `params.proveedor` no sea un id real:
 * la respuesta trae los renglones anidados de cada factura y no está paginada,
 * así que el listado de toda la empresa sería caro y, para una CxP, no significa
 * nada sin proveedor. Mismo criterio de centinela + `enabled` que el
 * `useCuentasPorPagar(proveedorId)` de `payments`.
 *
 * La llave incluye los parámetros, de modo que cambiar de proveedor consulta y
 * cachea por separado en vez de reusar las facturas del anterior.
 *
 * Devuelve TODAS las facturas del proveedor que coincidan con `params`: no
 * excluye las que ya tienen una CxP (el endpoint no ofrece ese filtro). Cruzarlas
 * contra el listado de CxP es cosa del selector.
 *
 * Expone el `isError` crudo A PROPÓSITO (no pasa por `useGuardedQuery`, #239):
 * su único consumidor, el Paso 1 del alta de CxP (`AccountPayableInvoiceStep`),
 * trata como error CUALQUIER lectura fallida después de montar, porque elegir
 * con la copia en caché podría ofrecer una factura que ya tiene CxP.
 */
export const useFacturasProveedor = (
  params: FacturaProveedorQueryParams,
  /** `refetchOnMount: "always"`: relee al montar aunque la caché esté fresca. */
  { refetchOnMount }: { refetchOnMount?: "always" } = {},
) => {
  const proveedor = params.proveedor ?? 0;

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
  } = useQuery<FacturaProveedor[]>({
    queryKey: ["facturas-proveedor", params],
    queryFn: () => getSupplierInvoices(params),
    enabled: proveedor > 0,
    ...(refetchOnMount ? { refetchOnMount } : {}),
  });

  return {
    facturasProveedor: data ?? [],
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
  };
};
