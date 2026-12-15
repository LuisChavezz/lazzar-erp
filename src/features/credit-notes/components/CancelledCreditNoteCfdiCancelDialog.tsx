"use client";

import { useState } from "react";
import { StampConfirmDialog } from "@/src/components/StampConfirmDialog";
import { SatCancelMotiveSelect } from "@/src/components/SatCancelMotiveSelect";
import { FormTextarea } from "@/src/components/FormTextarea";
import {
  SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE,
  type SatCancelMotive,
} from "@/src/constants/satCancelMotives";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { CANCEL_REASON_MAX } from "@/src/features/document-cancellation/constants/documentCancellation";
import { CancelReasonFormSchema } from "@/src/features/document-cancellation/schemas/cancel-reason.schema";
import type { NotaCredito } from "../interfaces/credit-note.interface";
import { useCancelCancelledNotaCreditoCfdi } from "../hooks/useCancelCancelledNotaCreditoCfdi";
import {
  CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL,
  CANCELLED_CREDIT_NOTE_CFDI_ALREADY_REQUESTED_MESSAGE,
  getCreditNoteLockedSatCancelMotive,
  isCreditNoteCfdiCancellationRequested,
} from "../utils/creditNoteCancellation";

/** Lo mínimo para nombrar la nota, avisar de la solicitud y fijar el motivo SAT. */
export type CancelledCreditNoteCfdiCancelTarget = Pick<NotaCredito, "id" | "folio"> &
  Pick<
    NotaCredito,
    | "cfdi_cancelado"
    | "cfdi_cancelacion_solicitada"
    | "cfdi_cancelacion_motivo"
    | "cfdi_cancelacion_en_curso_desde"
  >;

interface CancelledCreditNoteCfdiCancelDialogProps {
  nota: CancelledCreditNoteCfdiCancelTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Aviso cuando el precheck encontró la cancelación solicitada después de abrir el diálogo. */
const REQUESTED_SINCE_OPENED_MESSAGE =
  "La cancelación del CFDI se solicitó después de abrir este diálogo. Revisa el aviso y confirma de nuevo.";

/**
 * Confirmación de "Cancelar CFDI ante el SAT" para una nota que YA está
 * `Cancelada` en el ERP y cuyo CFDI de egreso sigue vigente (nucleo-erp#1885),
 * modelada en `CancelledInvoiceCfdiCancelDialog`. El texto dice que en el ERP no
 * cambia nada más, y el `motivo` que exige toda cancelación (EC-950) no reemplaza
 * el motivo ya registrado: el backend lo agrega a `observaciones`. Pide el motivo
 * SAT (`SatCancelMotiveSelect`: 02 o 03, obligatorio y sin valor por defecto;
 * Confirmar queda deshabilitado sin él), fijo y bloqueado con la cancelación ya
 * solicitada o un intento sin respuesta.
 *
 * Usa la confirmación del timbrado (`StampConfirmDialog`): no se cierra a media
 * petición y se cierra al TERMINAR con cualquier resultado, salvo el `400` de
 * `motivo` (bajo el campo) y `needs-confirmation`, que deja el diálogo abierto
 * con la nota fresca, su aviso y una nota. El motivo SAT elegido, el motivo
 * escrito y la nota fresca son estado de ESTA apertura (llevan el `session.id`).
 */
export function CancelledCreditNoteCfdiCancelDialog({
  nota,
  open,
  onOpenChange,
}: CancelledCreditNoteCfdiCancelDialogProps) {
  const session = useDialogSession(open, nota);
  const [fresh, setFresh] = useState<{
    sessionId: number;
    nota: CancelledCreditNoteCfdiCancelTarget;
    notice: string;
  } | null>(null);
  const [choice, setChoice] = useState<{ sessionId: number; motive: SatCancelMotive } | null>(null);
  const [reason, setReason] = useState<{ sessionId: number; text: string; error: string | null } | null>(
    null,
  );
  const reconfirm = fresh !== null && fresh.sessionId === session.id;
  const target = reconfirm ? fresh.nota : session.snapshot;
  const notaLabel = target ? target.folio || `#${target.id}` : "";
  const requested = target ? isCreditNoteCfdiCancellationRequested(target) : false;
  const lockedMotive = target ? getCreditNoteLockedSatCancelMotive(target) : null;
  const chosenMotive = choice !== null && choice.sessionId === session.id ? choice.motive : null;
  const motivo = reason !== null && reason.sessionId === session.id ? reason.text : "";
  const motivoError = reason !== null && reason.sessionId === session.id ? reason.error : null;
  const motivoSat = lockedMotive ?? chosenMotive;

  const { cancelCfdi, isCancelling, isIdle } = useCancelCancelledNotaCreditoCfdi(target?.id ?? 0);

  const description =
    (reconfirm && fresh ? `${fresh.notice} ` : "") +
    `La nota ${notaLabel} ya está cancelada en el ERP, pero su CFDI de egreso sigue vigente ante el SAT. ` +
    "Se cancelará solo el CFDI ante el SAT, con el motivo que elijas. " +
    "En el ERP no cambia nada más: ni el estatus de la nota, ni la cuenta por cobrar de la factura, ni las pólizas." +
    (requested ? ` ${CANCELLED_CREDIT_NOTE_CFDI_ALREADY_REQUESTED_MESSAGE}` : "");

  return (
    <StampConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL}
      description={description}
      confirmText="Cancelar CFDI"
      busyText="Cancelando CFDI…"
      confirmColor="red"
      isStamping={isCancelling}
      isIdle={isIdle}
      confirmDisabled={motivoSat === null}
      onConfirm={() => {
        if (!target || motivoSat === null) return;
        const sessionId = session.id;
        const parsed = CancelReasonFormSchema.safeParse({ motivo });
        if (!parsed.success) {
          setReason({ sessionId, text: motivo, error: parsed.error.issues[0]?.message ?? "Motivo inválido" });
          return;
        }
        cancelCfdi(
          { shownRequested: requested, motivoSat, motivo: parsed.data.motivo },
          {
            onDone: () => onOpenChange(false),
            onMotivoError: (message) => setReason({ sessionId, text: motivo, error: message }),
            onNeedsConfirmation: (current) =>
              setFresh({
                sessionId,
                nota: current,
                // Lo que cambió: la solicitud o, si no, el motivo fijo.
                notice:
                  !requested && isCreditNoteCfdiCancellationRequested(current)
                    ? REQUESTED_SINCE_OPENED_MESSAGE
                    : SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE,
              }),
          },
        );
      }}
    >
      {target && (
        <div className="space-y-4">
          <SatCancelMotiveSelect
            id={`cancelled-credit-note-cfdi-motivo-sat-${target.id}`}
            value={chosenMotive}
            lockedMotive={lockedMotive}
            disabled={isCancelling}
            onChange={(motive) => setChoice({ sessionId: session.id, motive })}
          />
          <div>
            <FormTextarea
              id={`cancelled-credit-note-cfdi-motivo-${target.id}`}
              label="Motivo"
              aria-describedby={`cancelled-credit-note-cfdi-motivo-${target.id}-help`}
              name="motivo"
              rows={3}
              placeholder="Explica por qué se cancela el CFDI"
              value={motivo}
              maxLength={CANCEL_REASON_MAX}
              disabled={isCancelling}
              error={motivoError ? { message: motivoError } : undefined}
              onChange={(event) => setReason({ sessionId: session.id, text: event.target.value, error: null })}
            />
            <p
              id={`cancelled-credit-note-cfdi-motivo-${target.id}-help`}
              className="mt-1 ml-1 text-xs text-slate-500 dark:text-slate-400"
            >
              No reemplaza el motivo con que se canceló la nota: queda como nota en sus observaciones. Máximo{" "}
              {CANCEL_REASON_MAX} caracteres.
            </p>
          </div>
        </div>
      )}
    </StampConfirmDialog>
  );
}
