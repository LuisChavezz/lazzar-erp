import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
// Fetcher ÚNICO del listado ligero, en el módulo dueño de las facturas de proveedor.
import { getSupplierInvoicesLigeras } from "@/src/features/supplier-invoices/services/actions";
import type {
  FacturaProveedorLigera,
  FacturaProveedorLigeraQueryParams,
} from "@/src/features/supplier-invoices/interfaces/supplier-invoice.interface";

/**
 * Lo que pide el Paso 1 del alta manual de CxP: las facturas `Registrada` del
 * proveedor SIN ninguna cuenta por pagar (`sin_cxp=true`, nucleo-erp#1634; el
 * backend cuenta cualquier CxP, también una Cancelada, igual que la unicidad
 * `uq_cxp_factura_proveedor` que rechazaría el alta), en el listado LIGERO: el
 * paso no usa las partidas.
 */
export const facturasSinCxpParams = (proveedor: number): FacturaProveedorLigeraQueryParams => ({
  ligero: true,
  proveedor,
  estatus: "Registrada",
  sin_cxp: true,
});

/** Llave y petición del Paso 1: las comparten el hook y las pruebas. */
export const facturasSinCxpQuery = (proveedor: number) => {
  const params = facturasSinCxpParams(proveedor);
  return {
    queryKey: ["facturas-proveedor", params] as const,
    queryFn: () => getSupplierInvoicesLigeras(params),
  };
};

/**
 * useFacturasProveedor
 *
 * Facturas de proveedor que el Paso 1 del alta manual de CxP ofrece
 * (`GET /finanzas/facturas-proveedor/`, ver `facturasSinCxpParams`). El cruce
 * contra las CxP lo hace el SERVIDOR: antes se pedían también todas las CxP del
 * proveedor y se cruzaban aquí.
 *
 * La consulta queda DESHABILITADA mientras `proveedor` no sea un id real: sin
 * proveedor la lista no significa nada para una CxP. Mismo criterio de
 * centinela + `enabled` que el `useCuentasPorPagar(proveedorId)` de `payments`.
 * La llave cuelga de `["facturas-proveedor"]`, así que toda invalidación de
 * facturas de proveedor la alcanza, y cambiar de proveedor consulta y cachea
 * por separado.
 *
 * Pasa por `useGuardedQuery`: expone `isInitialError` (nunca cargó) y no el
 * `isError` crudo. Su único consumidor, el Paso 1 del alta de CxP
 * (`AccountPayableInvoiceStep`), además trata como error una relectura fallida
 * después de montar (`readFailedAfterMount`, con `isFetchedAfterMount`,
 * `errorUpdatedAt` y `dataUpdatedAt`), porque elegir con la copia en caché
 * podría ofrecer una factura que ya tiene CxP.
 */
export const useFacturasProveedor = (
  proveedor: number,
  /** `refetchOnMount: "always"`: relee al montar aunque la caché esté fresca. */
  { refetchOnMount }: { refetchOnMount?: "always" } = {},
) => {
  const {
    data,
    isLoading,
    isInitialError,
    error,
    refetch,
    isFetching,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
  } = useGuardedQuery<FacturaProveedorLigera[]>(
    {
      ...facturasSinCxpQuery(proveedor),
      enabled: proveedor > 0,
      ...(refetchOnMount ? { refetchOnMount } : {}),
    },
    { toastId: "facturas-proveedor-sin-cxp-refetch-error" },
  );

  return {
    facturasProveedor: data ?? [],
    isLoading,
    isInitialError,
    error,
    refetch,
    isFetching,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
  };
};
