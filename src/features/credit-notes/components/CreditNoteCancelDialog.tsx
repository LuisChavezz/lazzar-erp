"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { MainDialog } from "@/src/components/MainDialog";
import { FormTextarea } from "@/src/components/FormTextarea";
import { FormCancelButton, FormSubmitButton } from "@/src/components/FormButtons";
import { FormErrorBanner } from "@/src/components/FormErrorBanner";
import { SatCancelMotiveSelect } from "@/src/components/SatCancelMotiveSelect";
import {
  SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE,
  type SatCancelMotive,
} from "@/src/constants/satCancelMotives";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { CANCEL_REASON_MAX } from "@/src/features/document-cancellation/constants/documentCancellation";
import { CancelReasonFormSchema } from "@/src/features/document-cancellation/schemas/cancel-reason.schema";
import type { NotaCredito } from "../interfaces/credit-note.interface";
import { useCancelNotaCredito } from "../hooks/useCancelNotaCredito";
import {
  getCreditNoteCancelCfdiNotice,
  isCreditNoteCfdiCancellationRequested,
  resolveCreditNoteCancelMotivoSat,
} from "../utils/creditNoteCancellation";

/**
 * Lo mínimo para cancelar y nombrar la nota y avisar de su CFDI; sirve la fila
 * del listado, el retrieve o solo `{ id, folio }` (la nota que ninguna lista
 * trae: sin flags el diálogo no avisa del SAT, y si resulta timbrada el precheck
 * de `useCancelNotaCredito` pide confirmar de nuevo con la nota fresca).
 */
export type CreditNoteCancelTarget = Pick<NotaCredito, "id" | "folio"> &
  Partial<
    Pick<
      NotaCredito,
      | "cfdi_uuid"
      | "cfdi_cancelado"
      | "cfdi_cancelacion_solicitada"
      | "cfdi_cancelacion_motivo"
      | "cfdi_cancelacion_en_curso_desde"
    >
  >;

interface CreditNoteCancelDialogProps {
  nota: CreditNoteCancelTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Diálogo de CANCELACIÓN de una nota de crédito
 * (`POST /finanzas/notas-credito/{id}/cancelar/`), modelado en
 * `InvoiceCancelDialog` (nucleo-erp#1885, EC-1105), con el motivo OBLIGATORIO
 * de toda cancelación de Finanzas (EC-950): el mismo schema y tope que
 * `CancelReasonDialog`.
 *
 * Lo monta el dueño de la vista (`CreditNoteList`), NO la celda de la fila: al
 * cancelar, el refetch puede sacar la fila de un listado filtrado por estatus.
 *
 * El doble envío lo corta el candado por nota de `useCancelNotaCredito`. Solo se
 * cierra cuando la petición termina sin error —incluidos "ya estaba
 * cancelada" y la cancelación solicitada, que el hook avisa—; ante un error
 * queda abierto con el motivo escrito y muestra el mensaje del backend tal cual
 * (además del toast). El `400` de `motivo` va bajo su campo.
 *
 * En una nota timbrada avisa que `cancelar/` cancela primero su CFDI ante el
 * SAT, que ya está solicitada (confirmar vuelve a consultar al SAT) o que el
 * SAT ya lo canceló y solo falta el ERP (`getCreditNoteCancelCfdiNotice`).
 * Cuando va a cancelar un CFDI vigente (`willCreditNoteCancelReachSat`) pide el
 * motivo SAT (`SatCancelMotiveSelect`: solo 02 y 03, obligatorio y sin valor
 * por defecto; fijo y bloqueado si ya hay una solicitud pendiente o un intento
 * sin respuesta) y lo manda como `motivo_sat`. Si algo de eso cambió desde que
 * se abrió, `useCancelNotaCredito` no hace el POST: el formulario muestra la
 * nota fresca con su aviso y pide confirmar de nuevo.
 */
export function CreditNoteCancelDialog({ nota, open, onOpenChange }: CreditNoteCancelDialogProps) {
  const session = useDialogSession(open, nota);
  const target = session.snapshot;
  const notaLabel = target ? target.folio || `#${target.id}` : "";

  const { cancel, isCancelling, isIdle } = useCancelNotaCredito(target?.id ?? 0);

  const handleOpenChange = (next: boolean) => {
    // No se cierra a media petición: el resultado (éxito o error) debe verse.
    // `isIdle()` lee la caché de mutaciones de forma síncrona.
    if (!next && !isIdle()) return;
    onOpenChange(next);
  };

  return (
    <MainDialog
      open={open}
      onOpenChange={handleOpenChange}
      maxWidth="480px"
      showCloseButton={false}
      title="Cancelar nota de crédito"
      description={`La nota ${notaLabel} quedará como Cancelada. Si estaba emitida, su importe se devolverá al saldo por cobrar de la factura. La nota se conserva en el listado. Esta acción no se puede deshacer.`}
    >
      {target && (
        <CreditNoteCancelForm
          key={session.id}
          target={target}
          isPending={isCancelling}
          onClose={() => handleOpenChange(false)}
          // Cierre directo, sin pasar por `handleOpenChange`: ya terminó.
          onSubmit={(variables, callbacks) =>
            cancel(variables, { onSuccess: () => onOpenChange(false), ...callbacks })
          }
        />
      )}
    </MainDialog>
  );
}

/** Aviso cuando el precheck encontró la nota timbrada después de abrir el diálogo. */
const STAMPED_SINCE_OPENED_MESSAGE =
  "La nota se timbró después de abrir este diálogo. Revisa el aviso y confirma de nuevo.";

/** Aviso cuando el precheck encontró la cancelación solicitada después de abrir el diálogo. */
const REQUESTED_SINCE_OPENED_MESSAGE =
  "La cancelación del CFDI se solicitó después de abrir este diálogo. Revisa el aviso y confirma de nuevo.";

/** Validación del selector al confirmar sin motivo. */
const MOTIVO_SAT_REQUIRED_MESSAGE = "Elige el motivo de cancelación ante el SAT.";

interface CreditNoteCancelFormProps {
  /** La nota como estaba al abrir el diálogo. */
  target: CreditNoteCancelTarget;
  isPending: boolean;
  onClose: () => void;
  onSubmit: (
    variables: {
      motivo: string;
      motivoSat: SatCancelMotive | null;
      shownStamped: boolean;
      shownRequested: boolean;
    },
    callbacks: {
      onNeedsConfirmation: (nota: NotaCredito) => void;
      onError: (message: string) => void;
      onMotivoError: (message: string) => void;
    },
  ) => void;
}

/**
 * Contenido del diálogo; se monta nuevo en cada apertura (`key`). `shown` es lo
 * que el usuario ve: pasa a la nota fresca si se timbró, su cancelación quedó
 * solicitada o su motivo SAT quedó fijo después de abrir.
 */
function CreditNoteCancelForm({ target, isPending, onClose, onSubmit }: CreditNoteCancelFormProps) {
  const [shown, setShown] = useState<CreditNoteCancelTarget>(target);
  const [motivo, setMotivo] = useState("");
  const [motivoError, setMotivoError] = useState<string | null>(null);
  const [motivoSat, setMotivoSat] = useState<SatCancelMotive | null>(null);
  const [motivoSatError, setMotivoSatError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [reconfirmNotice, setReconfirmNotice] = useState<string | null>(null);
  const cfdiNotice = getCreditNoteCancelCfdiNotice(shown);
  const cancellationRequested = isCreditNoteCfdiCancellationRequested(shown);
  const {
    reachesSat,
    locked: lockedMotivoSat,
    toSend: motivoSatToSend,
    missing: missingMotivoSat,
  } = resolveCreditNoteCancelMotivoSat(shown, motivoSat);
  const motivoId = `credit-note-cancel-motivo-${shown.id}`;
  const motivoHelpId = `${motivoId}-help`;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = CancelReasonFormSchema.safeParse({ motivo });
    if (missingMotivoSat) setMotivoSatError(MOTIVO_SAT_REQUIRED_MESSAGE);
    if (!parsed.success) setMotivoError(parsed.error.issues[0]?.message ?? "Motivo inválido");
    if (!parsed.success || missingMotivoSat) return;
    setSubmitError(null);
    setReconfirmNotice(null);
    onSubmit(
      {
        motivo: parsed.data.motivo,
        motivoSat: motivoSatToSend,
        // Lo que vio el usuario: el aviso del SAT solo con un CFDI vigente.
        shownStamped: reachesSat,
        shownRequested: cancellationRequested,
      },
      {
        onNeedsConfirmation: (fresh) => {
          // Lo que cambió: el CFDI vigente, la solicitud o, si no, el motivo fijo.
          setReconfirmNotice(
            !reachesSat
              ? STAMPED_SINCE_OPENED_MESSAGE
              : !cancellationRequested && isCreditNoteCfdiCancellationRequested(fresh)
                ? REQUESTED_SINCE_OPENED_MESSAGE
                : SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE,
          );
          setShown(fresh);
        },
        onError: setSubmitError,
        onMotivoError: setMotivoError,
      },
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 py-1">
      {reconfirmNotice && (
        <p
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-100 dark:bg-amber-500/15 px-4 py-3 text-sm font-medium text-amber-900 dark:text-amber-100"
        >
          {reconfirmNotice}
        </p>
      )}
      {cfdiNotice && (
        <p className="rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          {cfdiNotice}
        </p>
      )}
      {reachesSat && (
        <SatCancelMotiveSelect
          id={`credit-note-cancel-motivo-sat-${shown.id}`}
          value={motivoSat}
          lockedMotive={lockedMotivoSat}
          disabled={isPending}
          error={motivoSatError}
          onChange={(next) => {
            setMotivoSat(next);
            setMotivoSatError(null);
          }}
        />
      )}
      <FormTextarea
        id={motivoId}
        label="Motivo"
        aria-describedby={motivoHelpId}
        name="motivo"
        rows={3}
        placeholder="Explica por qué se cancela la nota"
        value={motivo}
        maxLength={CANCEL_REASON_MAX}
        disabled={isPending}
        error={motivoError ? { message: motivoError } : undefined}
        onChange={(event) => {
          setMotivo(event.target.value);
          if (motivoError) setMotivoError(null);
        }}
      />
      <p id={motivoHelpId} className="-mt-2 ml-1 text-xs text-slate-500 dark:text-slate-400">
        Queda como motivo de la cancelación; no se envía al SAT. Máximo {CANCEL_REASON_MAX} caracteres.
      </p>
      <FormErrorBanner message={submitError} />
      <div className="flex justify-end gap-3 pt-1">
        <FormCancelButton label="Volver" onClick={onClose} disabled={isPending} />
        <FormSubmitButton
          isPending={isPending}
          loadingLabel="Cancelando…"
          className="bg-red-600! hover:bg-red-700! focus:ring-red-500!"
        >
          Cancelar nota
        </FormSubmitButton>
      </div>
    </form>
  );
}
