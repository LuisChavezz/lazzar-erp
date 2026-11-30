"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { sendRfidReadBatch } from "../utils/rfidReadBatch";
import { refreshListAfterReading, refreshReadsFromEnd } from "../utils/rfidReconciliationCache";
import { RfidReadQueueCore, type RfidReadQueueSnapshot } from "../utils/rfidReadQueueCore";

export interface RfidReadQueue extends RfidReadQueueSnapshot {
  /** Acumula un EPC; `flush`, al terminar la entrega de la antena, lo manda. */
  enqueue: (epc: string) => void;
  flush: () => void;
  retry: () => void;
  discard: () => void;
  /** Relee el listado cuando no quede nada por enviar. */
  requestListRefresh: () => void;
}

/**
 * Cola de lecturas de un encuadre (`RfidReadQueueCore`, ver ahí las reglas) por
 * cada apertura del detalle: vive mientras `open`. Además de las últimas 50
 * lecturas lleva los totales por resultado (`tally`) y TODAS las no
 * registradas con su mensaje (`rejected`).
 *
 * Cada envío refresca el detalle (`sendRfidReadBatch`). El listado se relee una
 * vez, al pausar la lectura o cerrar el detalle, y nunca con un envío en vuelo.
 */
export function useRfidReadQueue(reconciliationId: number, open: boolean): RfidReadQueue {
  const queryClient = useQueryClient();
  // Una cola por apertura del detalle, creada en el primer render.
  const [core] = useState(
    () =>
      new RfidReadQueueCore({
        send: (epcs) => sendRfidReadBatch(queryClient, reconciliationId, epcs),
        onStop: (message) => toast.error(message, { id: `rfid-read-stop-${reconciliationId}` }),
        refreshList: () => refreshListAfterReading(queryClient),
        onSettledAfterClose: () => void refreshReadsFromEnd(queryClient, reconciliationId),
      }),
  );
  const snapshot = useSyncExternalStore(core.subscribe, core.getSnapshot, core.getSnapshot);

  useEffect(() => {
    if (!open) return;
    core.activate();
    return () => core.dispose();
  }, [core, open]);

  return {
    ...snapshot,
    enqueue: core.enqueue,
    flush: core.flush,
    retry: core.retry,
    discard: core.discard,
    requestListRefresh: core.requestListRefresh,
  };
}
