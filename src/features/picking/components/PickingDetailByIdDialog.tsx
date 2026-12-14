"use client";

import { RouteIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { Button } from "@/src/components/Button";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { usePickingDetail } from "../hooks/usePickingDetail";
import { mapPickingToRow } from "../utils/picking.utils";
import { PickingDetailContent } from "./PickingDetailDialog";
import { PickingPdfButton } from "./PickingPdfButton";
import { WmsCancelHeaderActions } from "@/src/features/wms-cancellations/components/WmsCancelHeaderActions";
import { isPickingCancelled, pickingCancelDialogContent } from "../utils/pickingCancelAction";

interface PickingDetailByIdDialogProps {
  /** Id del picking a consultar. `null` mantiene la consulta apagada. */
  orderId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Detalle de un surtido POR ID, el único diálogo de detalle de picking: lo
 * abren el listado de picking (cuyas filas, de `?vista=lista`, no traen
 * renglones), el detalle de pedido (registro `CLICKABLE_DOC_TIPOS`) y la
 * auditoría documental, con la firma `{ orderId, open, onOpenChange }`:
 *  1. trae el `Picking` completo por id (`usePickingDetail`);
 *  2. lo enriquece a `PickingRow` con `mapPickingToRow(picking, dataUpdatedAt)`
 *     (`esta_vencida`);
 *  3. renderiza un ÚNICO `MainDialog` que solo intercambia su contenido
 *     (loader → error → `PickingDetailContent`): al mantener el mismo shell
 *     montado, la transición carga→dato NO remonta el modal (sin parpadeo de
 *     cierre/apertura ni reset de foco).
 *
 * No depende de la consulta del listado: fetchea por id.
 */
export function PickingDetailByIdDialog({
  orderId,
  open,
  onOpenChange,
}: PickingDetailByIdDialogProps) {
  const { picking, fetchedAt, isFetching, isInitialError, isNotFound, error, refetch } =
    usePickingDetail(orderId);

  // `fetchedAt` como "ahora": fijado al leer, no en render (ver `usePickingDetail`).
  // Un refetch fallido CONSERVA `picking` (solo toast), así que el cuerpo —y un
  // traslado abierto con su aviso— sigue montado; sin datos se muestra el error.
  const row = picking ? mapPickingToRow(picking, fetchedAt) : null;

  // Sin id válido la consulta queda apagada (`usePickingDetail`): ni carga ni error.
  const hasId = orderId !== null && orderId > 0;

  // Sin datos ni error se sigue cargando, no solo con `isLoading`: una carga
  // sin conexión queda en pausa (pendiente, sin pedir).
  const hasError = isInitialError || isNotFound;
  const subtitle = row ? row.folio : !hasId ? "" : hasError ? "Error al cargar" : "Cargando…";

  // "Descargar PDF" (EC-858) y, con `WMS-CANCELAR`, "Cancelar" (EC-945) junto
  // al título, una vez cargado el surtido.
  const pdfAction = row ? (
    <WmsCancelHeaderActions
      available={!isPickingCancelled(row)}
      buttonLabel="Cancelar"
      content={pickingCancelDialogContent(row)}
    >
      <PickingPdfButton picking={row} />
    </WmsCancelHeaderActions>
  ) : null;

  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="820px"
      showCloseButton={true}
      headerAction={pdfAction}
      title={
        // Con acción, el encabezado de `MainDialog` ya reserva el espacio de la X.
        <div className={`flex items-center gap-2.5 ${pdfAction ? "" : "pr-8"}`}>
          <RouteIcon className="w-5 h-5 text-sky-500 shrink-0" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              Detalle de Surtido
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {subtitle}
            </p>
          </div>
        </div>
      }
    >
      {row ? (
        <PickingDetailContent picking={row} />
      ) : !hasId ? null : hasError ? (
        // 404 definitivo (no existe o fuera de alcance: el backend fusiona ambos)
        // o carga inicial fallida sin datos en caché. Sin id (consulta apagada)
        // no hay nada que mostrar: la rama de arriba deja el cuerpo vacío.
        <div className="space-y-3">
          <ErrorState
            title="No se pudo cargar el surtido"
            message={
              isNotFound
                ? "No existe o no tienes acceso a él."
                : detailLoadErrorMessage(error, {
                    subject: "el surtido",
                    forbiddenFallback: "No tienes permiso para ver este surtido.",
                  })
            }
          />
          {/* Con el mismo criterio que el `retry` de la consulta: un 4xx
              (salvo 408 y 429) daría la misma respuesta. */}
          {isInitialError && isRetryableLoadError(error) && (
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
                Reintentar
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Loader title="Cargando detalle del surtido..." className="py-16" />
      )}
    </MainDialog>
  );
}
