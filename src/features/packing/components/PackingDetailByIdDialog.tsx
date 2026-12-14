"use client";

import { PackingIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { Button } from "@/src/components/Button";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { usePackingDetail } from "../hooks/usePackingDetail";
import { PackingDetailContent, PackingHeaderActions } from "./PackingDetailDialog";

interface PackingDetailByIdDialogProps {
  /** Id del packing a consultar. `null` mantiene la consulta apagada. */
  orderId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Detalle de un embarque a partir de su id. Lo abren el listado de Embarque, la
 * hoja "Documentos" del pedido (registro `CLICKABLE_DOC_TIPOS`, que exige la
 * firma `{ orderId, open, onOpenChange }`) y la bitácora:
 *  1. trae el `Packing` por id (`usePackingDetail`);
 *  2. renderiza un ÚNICO `MainDialog` que solo intercambia su contenido
 *     (loader → error → `PackingDetailContent`): al mantener el mismo shell
 *     montado, la transición carga→dato NO remonta el modal (sin parpadeo de
 *     cierre/apertura ni reset de foco).
 *
 * A diferencia del wrapper de picking, aquí NO hay enriquecimiento: el contenido
 * consume el `Packing` crudo. No depende de la query del listado.
 */
export function PackingDetailByIdDialog({
  orderId,
  open,
  onOpenChange,
}: PackingDetailByIdDialogProps) {
  const { packing, isFetching, isInitialError, isNotFound, error, refetch } = usePackingDetail(orderId);

  // Sin id válido la consulta queda apagada (`usePackingDetail`): ni carga ni error.
  const hasId = orderId !== null && orderId > 0;

  // Un refetch fallido CONSERVA `packing` (solo toast, `useGuardedQuery`): el
  // cuerpo y sus acciones siguen montados; sin datos se muestra el error. Sin
  // datos ni error se sigue cargando, no solo con `isLoading`: una carga sin
  // conexión queda en pausa (pendiente, sin pedir).
  const hasError = isInitialError || isNotFound;
  const subtitle = packing ? packing.folio : !hasId ? "" : hasError ? "Error al cargar" : "Cargando…";

  // "Descargar PDF" (EC-858) y "Cancelar" (EC-945) junto al título, una vez
  // cargado el embarque. Nada accionable mientras carga o falla sin datos.
  const pdfAction = packing ? <PackingHeaderActions packing={packing} /> : null;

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
          <PackingIcon className="w-5 h-5 text-sky-500 shrink-0" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              Detalle de Embarque
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {subtitle}
            </p>
          </div>
        </div>
      }
    >
      {packing ? (
        <PackingDetailContent packing={packing} />
      ) : !hasId ? null : hasError ? (
        // 404 definitivo (no existe o fuera de alcance: el backend fusiona ambos)
        // o carga inicial fallida sin datos en caché.
        <div className="space-y-3">
          <ErrorState
            title="No se pudo cargar el embarque"
            message={
              isNotFound
                ? "No existe o no tienes acceso a él."
                : detailLoadErrorMessage(error, {
                    subject: "el embarque",
                    forbiddenFallback: "No tienes permiso para ver este embarque.",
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
        <Loader title="Cargando detalle del embarque..." className="py-16" />
      )}
    </MainDialog>
  );
}
