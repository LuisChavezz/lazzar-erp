import { queryOptions } from "@tanstack/react-query";
import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { getSupplierInvoice } from "../services/actions";
import type {
  FacturaProveedorLigera,
  FacturaProveedorRegistro,
} from "../interfaces/supplier-invoice.interface";

/**
 * Llave del detalle de una factura de proveedor. Vive bajo el prefijo
 * `["facturas-proveedor"]`, así que lo releen las mismas invalidaciones que el
 * listado (`invalidateSupplierInvoiceQueries`, el PDF, recepciones). Es un
 * OBJETO, no un arreglo: quien escriba por ese prefijo debe saltarlo.
 */
export const supplierInvoiceDetailKey = (id: number | null) =>
  ["facturas-proveedor", "detail", id] as const;

/**
 * `GET /finanzas/facturas-proveedor/{id}/`, con sus partidas, releído en cada
 * apertura de un diálogo (`refetchOnMount: "always"`) y apagado sin `id`.
 * `gcTime: 0`: la entrada no sobrevive al diálogo, así que una apertura
 * posterior nunca parte de una copia vieja. Mismo molde que
 * `cuentaPorPagarDetailOptions`.
 */
export const supplierInvoiceDetailOptions = (id: number | null) =>
  queryOptions<FacturaProveedorRegistro>({
    queryKey: supplierInvoiceDetailKey(id),
    queryFn: () => getSupplierInvoice(id as number),
    enabled: id !== null && id > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });

/** La fila con la que se abre el diálogo y cuándo se cargó su lista. */
interface SupplierInvoiceDialogSeed {
  row: FacturaProveedorLigera | undefined;
  /** `dataUpdatedAt` de esa lista; `0` = no se sabe (aún no ha cargado). */
  updatedAt: number;
}

/**
 * La factura de los diálogos del listado (detalle, edición y confirmaciones),
 * leída de su detalle con las reglas de `useDialogRecord` (EC-1003): con filtros
 * de servidor, una lista puede no traer la factura, ser vieja o seguir mostrando
 * las filas del filtro anterior. Además, solo el detalle trae las partidas: la
 * fila ligera abre el diálogo al instante y aporta `num_partidas`.
 *
 * Sin fila (`?factura=` de una factura que el listado filtrado no trae), el
 * registro es `undefined` hasta que llega el detalle.
 *
 * - `isGone`: un `404` de una lectura de ESTA apertura (se borró o ya no es de
 *   la empresa).
 * - `isDetailError` / `retryDetail`: la lectura del detalle NUNCA cargó y falló
 *   por otra causa que un 404 (`isInitialError` de `useGuardedQuery`): un
 *   refetch fallido que conserva la copia no cuenta. Se leen de la MISMA
 *   consulta con un observador apagado (`enabled: false`, sin toast propio): no
 *   pide nada por su cuenta.
 */
export const useSupplierInvoiceDialogRecord = (id: number | null, seed: SupplierInvoiceDialogSeed) => {
  const options = supplierInvoiceDetailOptions(id);
  const { record, isGone } = useDialogRecord(id, {
    options,
    row: seed.row,
    rowUpdatedAt: seed.updatedAt,
    toastId: "factura-proveedor-dialog-refetch-error",
  });
  const { isInitialError, refetch } = useGuardedQuery(
    { ...options, enabled: false },
    { toastId: "factura-proveedor-dialog-state", silent: true, isDefinitiveError: isNotFoundError },
  );
  return {
    factura: record,
    isGone,
    isDetailError: id !== null && isInitialError && !isGone,
    retryDetail: () => void refetch(),
  };
};
