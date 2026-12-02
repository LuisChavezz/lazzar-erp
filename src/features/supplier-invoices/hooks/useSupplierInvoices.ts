import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getSupplierInvoicesLigeras } from "../services/actions";
import type {
  FacturaProveedorLigera,
  FacturaProveedorLigeraQueryParams,
} from "../interfaces/supplier-invoice.interface";

/** Filtros de la barra (y la SM) que viajan al listado ligero. */
export type SupplierInvoiceListFilters = Omit<FacturaProveedorLigeraQueryParams, "ligero">;

/**
 * Prefijo de las variantes del listado ligero de la pantalla. Sus filas NO
 * traen partidas: quien escriba en ellas (`useAjustarFacturaMaquila`) solo
 * puede poner los campos que la fila ligera tiene.
 */
export const SUPPLIER_INVOICES_LIST_KEY = ["facturas-proveedor", "list"] as const;

/** Llave de una variante del listado ligero. */
export const supplierInvoicesListKey = (filters: SupplierInvoiceListFilters = {}) =>
  [...SUPPLIER_INVOICES_LIST_KEY, { ligero: true, ...filters }] as const;

/**
 * useSupplierInvoices
 *
 * Listado LIGERO de facturas de proveedor (`?ligero=1`, EC-1015) de la pantalla
 * (EC-1010): cada factura trae `num_partidas` en lugar de sus partidas, así que
 * se pide sin acotar y abre con todos los proveedores. Las partidas se leen del
 * detalle (`useSupplierInvoiceDialogRecord`).
 *
 * LLAVE: `["facturas-proveedor", "list", { ligero: true, ...filtros }]`, también
 * sin filtros: el listado, las opciones de la barra y las de los encabezados
 * comparten esa petición. Bajo el prefijo `["facturas-proveedor"]` viven además
 * el detalle (`["facturas-proveedor", "detail", id]`, un objeto) y dos consultas
 * del listado COMPLETO, con partidas: la del selector de partidas del alta
 * (`["facturas-proveedor", { recepcion }]`) y la del selector de facturas del
 * alta de CxP (`["facturas-proveedor", { proveedor, estatus }]`).
 *
 * `placeholderData: keepPreviousData`: al cambiar un filtro se conservan las
 * filas del anterior (`isPlaceholderData`) mientras llega el nuevo. Un `400` (un
 * filtro inválido) no se reintenta.
 *
 * Las facturas dadas de baja (`activo=false`) se descartan aquí: el backend no
 * las filtra del listado y la pantalla no debe ofrecer acciones sobre ellas.
 */
export const useSupplierInvoices = (filters: SupplierInvoiceListFilters = {}) => {
  const {
    data,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useGuardedQuery<FacturaProveedorLigera[]>(
    {
      queryKey: supplierInvoicesListKey(filters),
      queryFn: () => getSupplierInvoicesLigeras({ ligero: true, ...filters }),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
    },
    { toastId: "facturas-proveedor-refetch-error" },
  );

  return {
    facturas: (data ?? []).filter((factura) => factura.activo !== false),
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  };
};
