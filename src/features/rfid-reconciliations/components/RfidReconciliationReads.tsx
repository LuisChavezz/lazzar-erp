"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/src/components/Button";
import { EmptyLines, SectionTitle, textOrDash } from "@/src/components/DetailDialogPrimitives";
import { ErrorState } from "@/src/components/ErrorState";
import { Loader } from "@/src/components/Loader";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortDateTime } from "@/src/utils/formatDate";
import { useRfidReconciliationReads } from "../hooks/useRfidReconciliationReads";
import type { RfidReconciliationReadLight } from "../interfaces/rfid-reconciliation.interface";
import { unassignedReadReason } from "../utils/rfidReadResult";
import { RfidVirtualTable } from "./RfidVirtualTable";

interface RfidReconciliationReadsProps {
  reconciliationId: number;
  /** `total_leido` del resumen: todas las lecturas, también las sin asignar. */
  total: number;
  /** Lo que creó esta sesión (`queue.created`). */
  created: readonly RfidReconciliationReadLight[];
  /** Cuántos envíos han terminado (`queue.posts`). */
  posts: number;
  /** Lectura en pausa, sin sondeo en vuelo y sin nada por enviar. */
  settled: boolean;
}

const COLUMNS = [
  { header: "EPC / código", className: "w-[34%]" },
  { header: "Producto", className: "w-[28%]" },
  { header: "Renglón", className: "w-[20%]" },
  { header: "Fecha", className: "w-[18%]" },
] as const;

/**
 * Lecturas del encuadre, la más reciente primero (`useRfidReconciliationReads`).
 * Mientras se lee, las nuevas entran arriba con cada tanda. Al quedar en pausa
 * y sin nada por enviar se relee una vez desde el final, por si otra sesión
 * leyó el mismo encuadre o un envío se guardó sin que llegara su respuesta.
 */
export function RfidReconciliationReads({
  reconciliationId,
  total,
  created,
  posts,
  settled,
}: RfidReconciliationReadsProps) {
  const reads = useRfidReconciliationReads(reconciliationId, created);
  const { rows, refreshFromEnd } = reads;

  const refreshedAtRef = useRef(posts);
  useEffect(() => {
    if (!settled || refreshedAtRef.current === posts) return;
    refreshedAtRef.current = posts;
    refreshFromEnd();
  }, [settled, posts, refreshFromEnd]);

  return (
    <div>
      <SectionTitle>Lecturas ({formatExactQuantityValue(total)})</SectionTitle>
      {reads.isInitialError && (
        <div className="mb-2 space-y-2">
          <ErrorState
            title="Error al cargar las lecturas"
            message={
              firstDrfFieldMessage(reads.error) ??
              extractErrorMessage(reads.error, "No se pudieron cargar las lecturas. Intenta de nuevo.")
            }
          />
          <Button
            variant="secondary"
            onClick={refreshFromEnd}
            disabled={reads.isFetching}
            className="px-3! py-1.5! text-xs!"
          >
            {reads.isFetching ? "Cargando..." : "Reintentar"}
          </Button>
        </div>
      )}
      {rows.length > 0 ? (
        <>
          <RfidVirtualTable
            label="Lecturas del encuadre"
            columns={COLUMNS}
            rows={rows}
            totalRows={total}
            getRowKey={(read) => read.id}
            renderCells={(read) => <ReadCells read={read} />}
            estimatedRowHeight={37}
            className="max-h-72 text-sm [&_table]:min-w-160"
          />
          <div className="flex flex-col items-center gap-2 py-2">
            {reads.isLoadMoreError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                No se pudieron cargar más lecturas.
              </p>
            )}
            {reads.hasNextPage && (
              <Button
                variant="secondary"
                onClick={() => void reads.loadMore()}
                disabled={reads.isFetching}
                className="px-3! py-1.5! text-xs!"
              >
                {reads.isFetchingNextPage ? "Cargando..." : reads.isLoadMoreError ? "Reintentar" : "Cargar más"}
              </Button>
            )}
          </div>
        </>
      ) : reads.isLoading ? (
        <Loader title="Cargando lecturas..." className="py-6" />
      ) : (
        !reads.isInitialError && <EmptyLines>Aún no hay lecturas.</EmptyLines>
      )}
    </div>
  );
}

function ReadCells({ read }: { read: RfidReconciliationReadLight }) {
  const reason = unassignedReadReason(read);
  return (
    <>
      <td className="px-3 py-2 font-mono break-all text-slate-700 dark:text-slate-200">{read.codigo_tag}</td>
      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
        {textOrDash(read.producto_variante_nombre || read.producto_nombre)}
      </td>
      <td className="px-3 py-2">
        {reason === null ? (
          <span className="text-emerald-600 dark:text-emerald-400">Asignada</span>
        ) : (
          <span className="text-amber-600 dark:text-amber-400">Sin asignar · {reason}</span>
        )}
      </td>
      <td className="px-3 py-2 tabular-nums text-slate-500 dark:text-slate-400">
        {formatShortDateTime(read.created_at)}
      </td>
    </>
  );
}
