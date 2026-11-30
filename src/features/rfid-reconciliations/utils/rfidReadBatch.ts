import type { QueryClient } from "@tanstack/react-query";
import type { RfidReadBatchResult } from "../interfaces/rfid-reconciliation.interface";
import { addRfidReconciliationReads } from "../services/actions";
import { refreshDetailAfterReads } from "./rfidReconciliationCache";

/** Candado por encuadre: un envío en vuelo también cuenta después de cerrar y reabrir el detalle. */
export const rfidReadBatchMutationKey = (id: number) => ["enviar-lecturas-encuadre-rfid", id] as const;

/** Lo que se conserva una tanda terminada en la caché de mutaciones. */
const READ_BATCH_GC_TIME = 60_000;

/**
 * Manda una tanda como mutación, sin componente: la cola la dispara y el envío
 * puede terminar después de cerrar el detalle. Vive en la caché de mutaciones,
 * así que quien reabra el encuadre ve que sigue en vuelo (`useMutationLock`).
 *
 * Al terminar, bien o mal (con red, timeout o 5xx pudo guardarse), invalida el
 * detalle ANTES de dejar de contar como en vuelo: "Aceptar" nunca ve la cola
 * vacía con los totales de antes. Sin reintentos (los lleva la cola) y sin
 * pausarse si no hay red: tiene que fallar para que la cola lo maneje.
 */
export const sendRfidReadBatch = (
  queryClient: QueryClient,
  id: number,
  epcs: string[],
  post: typeof addRfidReconciliationReads = addRfidReconciliationReads,
): Promise<RfidReadBatchResult> =>
  queryClient
    .getMutationCache()
    .build<RfidReadBatchResult, unknown, void, unknown>(queryClient, {
      mutationKey: rfidReadBatchMutationKey(id),
      mutationFn: () => post({ id, epcs }),
      onSettled: () => refreshDetailAfterReads(queryClient, id),
      retry: false,
      networkMode: "always",
      gcTime: READ_BATCH_GC_TIME,
    })
    .execute();
