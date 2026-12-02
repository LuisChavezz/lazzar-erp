import { queryOptions } from "@tanstack/react-query";
import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import { getCuentaPorPagar } from "../services/actions";
import type { CuentaPorPagar } from "../interfaces/accounts-payable.interface";

/**
 * Llave del detalle de una CxP. Vive bajo el prefijo `["cuentas-por-pagar"]`,
 * así que lo releen las mismas invalidaciones que el listado (pagos, facturas
 * de proveedor, mutaciones de CxP). Es un OBJETO, no un arreglo: quien escriba
 * por ese prefijo debe saltarlo.
 */
export const cuentaPorPagarDetailKey = (id: number | null) =>
  ["cuentas-por-pagar", "detail", id] as const;

/**
 * `GET /finanzas/cuentas-por-pagar/{id}/`, releído en cada apertura de un
 * diálogo (`refetchOnMount: "always"`) y apagado sin `id`. `gcTime: 0`: la
 * entrada no sobrevive al diálogo, así que una apertura posterior nunca parte
 * de una copia vieja.
 */
export const cuentaPorPagarDetailOptions = (id: number | null) =>
  queryOptions({
    queryKey: cuentaPorPagarDetailKey(id),
    queryFn: () => getCuentaPorPagar(id as number),
    enabled: id !== null && id > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });

/** La fila con la que se abre el diálogo y cuándo se cargó su lista. */
interface CuentaPorPagarDialogSeed {
  row: CuentaPorPagar | undefined;
  /** `dataUpdatedAt` de esa lista; `0` = no se sabe (aún no ha cargado). */
  updatedAt: number;
}

/**
 * La CxP de los diálogos del listado (detalle y confirmación de borrado), leída
 * de su detalle con las reglas de `useDialogRecord` (EC-1003): con filtros de
 * servidor, una lista puede no traer la cuenta, ser vieja o seguir mostrando
 * las filas del filtro anterior. La fila solo abre el diálogo al instante.
 *
 * `isGone`: un `404` de una lectura de ESTA apertura (la cuenta se borró o ya
 * no es de la empresa). `id` en `null`: ningún diálogo abierto.
 */
export const useCuentaPorPagarDialogRecord = (
  id: number | null,
  seed: CuentaPorPagarDialogSeed,
) => {
  const { record, isGone } = useDialogRecord(id, {
    options: cuentaPorPagarDetailOptions(id),
    row: seed.row,
    rowUpdatedAt: seed.updatedAt,
    toastId: "cuenta-por-pagar-dialog-refetch-error",
  });
  return { cuenta: record, isGone };
};
