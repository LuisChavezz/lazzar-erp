import { useState, useSyncExternalStore } from "react";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getRfidReconciliation } from "../services/actions";
import { rfidReconciliationDetailQueryKey } from "../constants/rfidReconciliations";
import { detailFreshness, type DetailFreshness } from "../utils/rfidReconciliationCache";
import type { RfidReconciliationDetail } from "../interfaces/rfid-reconciliation.interface";

/**
 * Detalle de UN encuadre (`GET .../{id}/?sin_lecturas=1`): cabecera y resumen,
 * sin las lecturas (`useRfidReconciliationReads`), por id. `0` = sin selección.
 * Lo usan dos pantallas: el diálogo de detalle (`RfidReconciliationDetailDialog`,
 * que abren el listado, el alta y la bitácora) y Nueva Recepción con
 * `?encuadre=` (`useReceiptEntryReconciliation`).
 *
 * El 404 (otra empresa o inexistente) es DEFINITIVO: no se reintenta ni
 * conserva lo cargado. El detalle pide `R-WMS-RECEPCIONES` (nucleo-erp#1439),
 * igual que la ruta y que abrirlo desde la bitácora, así que un 403 solo llega
 * si el permiso cambia con la sesión abierta: es un error como cualquier otro,
 * que no borra lo ya cargado.
 *
 * Ningún 4xx se reintenta solo (`retryUnlessClientError`, EC-1099): repetir la
 * petición da la misma respuesta. Red, 5xx, 408 y 429 conservan el reintento
 * global (un timeout tampoco se reintenta solo); si la carga inicial falla por
 * uno de ellos, las dos pantallas ofrecen "Reintentar" con el mismo criterio
 * (`isRetryableRfidReconciliationLoadError`). La llave cuelga de `["rfid-reconciliations"]`, así que todo lo que invalida ese
 * prefijo también la relee.
 *
 * Cada apertura la relee aunque esté en caché: otro equipo pudo leer el mismo
 * encuadre, y "Aceptar" espera esa respuesta (`useRfidReconciliationFreshness`).
 */
export const useRfidReconciliationDetail = (id: number) => {
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, refetch } =
    useGuardedQuery<RfidReconciliationDetail>(
      {
        queryKey: rfidReconciliationDetailQueryKey(id),
        queryFn: () => getRfidReconciliation(id),
        enabled: id > 0,
        refetchOnMount: "always",
        retry: retryUnlessClientError,
      },
      {
        toastId: "rfid-reconciliation-detail-refetch-error",
        errorMessage: "No se pudo actualizar el encuadre. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );
  return { data, isLoading, isFetching, isInitialError, isNotFound: isDefinitiveError, error, refetch };
};

/**
 * `detailFreshness` en vivo: `useQuery` no expone si su consulta está
 * invalidada. Cuenta como apertura el montaje de quien lo usa (el detalle monta
 * un contenido nuevo cada vez que se abre).
 */
export const useRfidReconciliationFreshness = (id: number): DetailFreshness => {
  const queryClient = useQueryClient();
  const [updatesAtOpen] = useState(
    () => queryClient.getQueryState(rfidReconciliationDetailQueryKey(id))?.dataUpdateCount ?? 0,
  );
  const getFreshness = () => detailFreshness(queryClient, id, updatesAtOpen);
  return useSyncExternalStore(
    (onChange) => queryClient.getQueryCache().subscribe(notifyManager.batchCalls(onChange)),
    getFreshness,
    getFreshness,
  );
};
