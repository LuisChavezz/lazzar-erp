"use client";

import { useIsMutating } from "@tanstack/react-query";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { StatusBadge } from "@/src/components/StatusBadge";
import { InfoField, InfoGrid, textOrDash } from "@/src/components/DetailDialogPrimitives";
import { ShieldCheckIcon } from "@/src/components/Icons";
import { useReceiptDetail } from "@/src/features/receipts/hooks/useReceiptDetail";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { formatLocalDate } from "@/src/utils/formatDate";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import {
  CREATE_QUALITY_INSPECTION_MUTATION_KEY,
  type QualityInspectionPendingCreate,
  type QualityRetryTarget,
} from "../hooks/useCreateQualityInspection";
import { QUALITY_PENDING_NOTE_ID } from "../constants/qualityPendingCreate";
import { QUALITY_TIPO_ORIGEN_CFG } from "../constants/qualityResultado";
import { QualityInspectionForm } from "./QualityInspectionForm";
import type {
  QualityInspector,
  QualityPendingReception,
} from "../interfaces/quality-inspection.interface";

interface QualityInspectionDialogProps {
  /** Recepción a inspeccionar. `null` = diálogo cerrado (sin consultas). */
  reception: QualityPendingReception | null;
  inspectores: QualityInspector[];
  canSubmit: boolean;
  onClose: () => void;
  /** La inspección pendiente (`useQualityInspectionPendingCreate`), de la vista. */
  pendingCreate: QualityInspectionPendingCreate;
  /** Donde se registra el formulario para el rechazo de «Reintentar envío». */
  retryTargetRef?: { current: QualityRetryTarget | null };
}

/**
 * Inspección de Calidad de una recepción.
 *
 * Los renglones y sus cantidades salen del onboarding de Calidad (la fila del
 * listado): son exactamente los que el POST exige. Al abrirse, el diálogo pide
 * además el detalle de la recepción (GET /compras/recepciones/{id}/), su única
 * petición, por lo que el onboarding no trae: SKU, código, talla y color de cada
 * renglón (también de una muestra). Se cruzan por el PK de `RecepcionDetalle`,
 * que es el `id` del renglón en los dos endpoints (y el `recepcion_detalle` del
 * POST).
 */
export function QualityInspectionDialog({
  reception,
  inspectores,
  canSubmit,
  onClose,
  pendingCreate,
  retryTargetRef,
}: QualityInspectionDialogProps) {
  const {
    data: detail,
    isLoading,
    isInitialError,
    isNotFound,
    error,
    refetch,
  } = useReceiptDetail(reception?.id ?? null);
  // Un 404 es definitivo en `useReceiptDetail` (EC-925); aquí se sigue
  // mostrando como error de carga, igual que antes.
  const isError = isInitialError || isNotFound;

  // Mientras el POST está en curso el diálogo NO se cierra por ninguna vía
  // (Escape y la X pasan por `onOpenChange`; el clic fuera ya lo bloquea
  // `MainDialog`, y "Cancelar" queda deshabilitado por el `fieldset`): cerrarlo
  // haría creer que se canceló una operación que sí mueve inventario.
  const isSubmitting = useIsMutating({ mutationKey: CREATE_QUALITY_INSPECTION_MUTATION_KEY }) > 0;

  return (
    <MainDialog
      open={reception !== null}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) onClose();
      }}
      maxWidth="880px"
      showCloseButton={false}
      title={
        <div className="flex items-center gap-2.5 pr-8">
          <ShieldCheckIcon className="w-5 h-5 text-emerald-500 shrink-0" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              Inspección de Calidad
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {reception?.folio ?? ""}
            </p>
          </div>
        </div>
      }
    >
      {reception && (
        <div className="space-y-5 mt-2">
          <InfoGrid>
            <InfoField label="Tipo de origen">
              <StatusBadge status={reception.tipo_origen} config={QUALITY_TIPO_ORIGEN_CFG} />
            </InfoField>
            <InfoField label="Proveedor">{textOrDash(reception.proveedor_nombre)}</InfoField>
            <InfoField label="Fecha de recepción">
              {formatLocalDate(reception.fecha_recepcion)}
            </InfoField>
            <InfoField label="Almacén">
              {textOrDash(reception.almacen_nombre)}
            </InfoField>
          </InfoGrid>

          <p className="text-xs text-slate-500 dark:text-slate-400 rounded-lg bg-slate-50 dark:bg-white/5 px-3 py-2">
            Al registrar, lo aprobado entra a existencias del almacén y la recepción queda
            cerrada. Se inspeccionan todos los renglones en un solo envío y no se puede repetir.
          </p>

          {/* Con una inspección sin respuesta no se registra otra: el aviso y
              «Reintentar envío», como en la recepción (EC-1098). Si es de otra
              recepción, dice cuál. */}
          {pendingCreate.isBlocked && (
            <PendingCreateNotice
              id={QUALITY_PENDING_NOTE_ID}
              documento="inspección"
              isRetrying={pendingCreate.isRetrying}
              lastAttempt={pendingCreate.lastAttempt}
              hint={pendingCreate.hint}
              summary={
                pendingCreate.pendingMeta && pendingCreate.pendingMeta.source !== reception.id
                  ? `recepción ${pendingCreate.pendingMeta.folio}`
                  : null
              }
              onRetry={() => {
                // Solo se cierra si el envío pendiente es de ESTA recepción; el
                // de otra deja el diálogo abierto con su captura, ya desbloqueado.
                const ownPending = pendingCreate.pendingMeta?.source === reception.id;
                void pendingCreate.retry().then((outcome) => {
                  if (ownPending && (outcome === "created" || outcome === "resolved")) onClose();
                });
              }}
            />
          )}

          {isLoading && <Loader title="Cargando detalle de la recepción..." className="py-10" />}

          {isError && (
            <div className="space-y-3">
              <ErrorState
                title="Error al cargar el detalle de la recepción"
                message={extractErrorMessage(error, "No se pudo cargar la información.")}
              />
              <div className="flex justify-center">
                <Button variant="secondary" onClick={() => void refetch()}>
                  Reintentar
                </Button>
              </div>
            </div>
          )}

          {detail && (
            <QualityInspectionForm
              // Un formulario por recepción: al cambiar de fila se reinicia.
              key={reception.id}
              reception={reception}
              inspectores={inspectores}
              lineInfo={
                new Map(
                  (detail.detalles ?? []).map((l) => [
                    l.id,
                    {
                      sku: l.producto_variante_sku ?? null,
                      codigo: l.producto_codigo ?? null,
                      talla: l.producto_variante_talla,
                      color: l.producto_variante_color,
                    },
                  ]),
                )
              }
              canSubmit={canSubmit}
              pendingCreate={pendingCreate}
              retryTargetRef={retryTargetRef}
              onSuccess={onClose}
              onStale={onClose}
              onCancel={onClose}
            />
          )}
        </div>
      )}
    </MainDialog>
  );
}
