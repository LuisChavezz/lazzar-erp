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
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { useCancelInvoice } from "../hooks/useCancelInvoice";
import { invoiceCancelErrorContent } from "./invoiceCancelErrorContent";
import {
  getInvoiceCancelCfdiNotice,
  getInvoiceLockedSatCancelMotive,
  isInvoiceCfdiCancellationRequested,
  willInvoiceCancelReachSat,
} from "../utils/invoiceCancellation";
import { isInvoiceStamped } from "../utils/invoiceStamping";
import { CANCEL_REASON_MAX } from "@/src/features/document-cancellation/constants/documentCancellation";
import { CancelReasonFormSchema } from "@/src/features/document-cancellation/schemas/cancel-reason.schema";

/**
 * Lo mínimo para cancelar y nombrar la factura y avisar de su CFDI; sirve
 * tanto la fila del listado como el retrieve (los dos traen los flags del
 * CFDI). Sin `cfdi_cancelado`, una timbrada muestra el aviso de "primero el
 * SAT". `cfdi_cancelacion_en_curso_desde` solo viene en el retrieve: desde el
 * listado, un intento en curso lo detecta el precheck de `useCancelInvoice`.
 */
export interface InvoiceCancelTarget {
  id: number;
  folio: string | null;
  cfdi_uuid: string | null;
  cfdi_cancelado?: boolean;
  cfdi_cancelacion_solicitada?: boolean;
  cfdi_cancelacion_motivo?: string | null;
  cfdi_cancelacion_en_curso_desde?: string | null;
}

interface InvoiceCancelDialogProps {
  invoice: InvoiceCancelTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Diálogo de CANCELACIÓN de una factura
 * (`POST /finanzas/facturas/{id}/cancelar/`), con el motivo OBLIGATORIO de toda
 * cancelación de Finanzas (nucleo-erp#1356, EC-950): el mismo schema y tope
 * que `CancelReasonDialog`.
 *
 * Lo monta el dueño de la vista (`InvoiceList`, `InvoiceMainSheet`), NO la
 * celda de la fila: al cancelar, el refetch puede sacar la fila de un listado
 * filtrado por estatus y la celda —con su diálogo— se desmontaría a media
 * operación.
 *
 * El doble envío lo corta el candado por factura de `useCancelInvoice` (la
 * mutación misma). Solo se cierra cuando la petición termina bien —incluido
 * el caso "ya estaba cancelada", que el hook avisa—; ante un error queda
 * abierto con el motivo escrito para reintentar y muestra el mensaje del
 * backend tal cual (además del toast).
 *
 * En una factura timbrada avisa que `cancelar/` cancela primero el CFDI ante
 * el SAT o, si el SAT ya lo canceló, que solo falta la parte del ERP
 * (`getInvoiceCancelCfdiNotice`). Cuando va a cancelar un CFDI vigente
 * (`willInvoiceCancelReachSat`) pide el motivo SAT (`SatCancelMotiveSelect`,
 * obligatorio y sin valor por defecto; fijo y bloqueado si ya hay una
 * solicitud pendiente o un intento sin respuesta) y lo manda como
 * `motivo_sat` (EC-808). El `motivo` NO va al SAT: el backend lo guarda como
 * `motivo_cancelacion` (y una nota en `observaciones`); su `400` se pinta bajo
 * el campo. Si la factura se timbró después de
 * abrir el diálogo (sin ese aviso), `useCancelInvoice` no hace el POST: el
 * formulario pasa a mostrar la factura fresca con el aviso del SAT y pide
 * confirmar de nuevo.
 *
 * Si la cancelación del CFDI ya está solicitada y pendiente de que el receptor
 * la acepte, ese aviso cambia por uno que dice que confirmar vuelve a
 * consultar al SAT (también `getInvoiceCancelCfdiNotice`). Si el SAT
 * la deja otra vez pendiente, el diálogo se cierra con un aviso (resultado
 * `requested` de `useCancelInvoice`), igual que la primera vez.
 *
 * El texto NO promete que las piezas regresen a existencia: el backend solo
 * las reintegra al cancelar una `Emitida` con renglones, y la respuesta no
 * trae ningún dato de inventario. Lo que sí ocurre siempre es que la factura
 * deja de contar en el avance del pedido y sus piezas vuelven a quedar
 * pendientes por facturar.
 */
export function InvoiceCancelDialog({ invoice, open, onOpenChange }: InvoiceCancelDialogProps) {
  const session = useDialogSession(open, invoice);
  const target = session.snapshot;
  const invoiceLabel = target ? target.folio || `#${target.id}` : "";

  const { cancel, isCancelling, isIdle } = useCancelInvoice(target?.id ?? 0);

  const handleOpenChange = (next: boolean) => {
    // No se cierra a media petición: el resultado (éxito o error) debe verse.
    // `isIdle()` lee la caché de mutaciones de forma síncrona, así que vale
    // desde el mismo clic de confirmar; `isCancelling` llega un render tarde
    // y solo pinta.
    if (!next && !isIdle()) return;
    onOpenChange(next);
  };

  return (
    <MainDialog
      open={open}
      onOpenChange={handleOpenChange}
      maxWidth="480px"
      showCloseButton={false}
      title="Cancelar factura"
      description={`La factura ${invoiceLabel} quedará como Cancelada y sus piezas volverán a quedar pendientes por facturar en el pedido. Esta acción no se puede deshacer.`}
    >
      {target && (
        <InvoiceCancelForm
          key={session.id}
          target={target}
          isPending={isCancelling}
          onClose={() => handleOpenChange(false)}
          // Cierre directo, sin pasar por `handleOpenChange`: la cancelación
          // ya terminó.
          onSubmit={(variables, callbacks) =>
            cancel(variables, { onSuccess: () => onOpenChange(false), ...callbacks })
          }
        />
      )}
    </MainDialog>
  );
}

/** Aviso cuando el precheck encontró la factura timbrada después de abrir el diálogo. */
const STAMPED_SINCE_OPENED_MESSAGE =
  "La factura se timbró después de abrir este diálogo. Revisa el aviso y confirma de nuevo.";

/** Aviso cuando el precheck encontró la cancelación solicitada después de abrir el diálogo. */
const REQUESTED_SINCE_OPENED_MESSAGE =
  "La cancelación del CFDI se solicitó después de abrir este diálogo. Revisa el aviso y confirma de nuevo.";

/** Validación del selector al confirmar sin motivo. */
const MOTIVO_SAT_REQUIRED_MESSAGE = "Elige el motivo de cancelación ante el SAT.";

interface InvoiceCancelFormProps {
  /** La factura como estaba al abrir el diálogo. */
  target: InvoiceCancelTarget;
  isPending: boolean;
  onClose: () => void;
  /**
   * `shownStamped` / `shownRequested`: si el aviso mostrado ya era el de una
   * factura timbrada / con la cancelación ya solicitada.
   * `onNeedsConfirmation` recibe la factura fresca y `onError` el mensaje del
   * fallo, para mostrarlos dentro del diálogo.
   */
  onSubmit: (
    variables: {
      motivo: string;
      motivoSat: SatCancelMotive | null;
      shownStamped: boolean;
      shownRequested: boolean;
    },
    callbacks: {
      onNeedsConfirmation: (invoice: InvoiceCancelTarget) => void;
      onError: (message: string) => void;
      onMotivoError: (message: string) => void;
    },
  ) => void;
}

/**
 * Contenido del diálogo; se monta nuevo en cada apertura (`key`), así que el
 * motivo, los errores y la factura mostrada arrancan desde el `target` de esa
 * apertura. `shown` es lo que el usuario ve: pasa a la factura fresca si se
 * timbró, su cancelación quedó solicitada o su motivo SAT quedó fijo después
 * de abrir. `motivo` es el nombre del backend; el motivo SAT es otro
 * (`motivoSat`). Los errores de `motivo` y `motivo_sat` (los de su validación
 * y el `400` de `motivo`) van en `useFormFieldErrors`, como en
 * `CreditNoteCancelDialog`: el del servidor gana y editar el campo quita los dos.
 */
function InvoiceCancelForm({ target, isPending, onClose, onSubmit }: InvoiceCancelFormProps) {
  const [shown, setShown] = useState(target);
  const [motivo, setMotivo] = useState("");
  const [motivoSat, setMotivoSat] = useState<SatCancelMotive | null>(null);
  const { getError, setClientFieldError, setServerFieldError, clearFieldErrors, clearServerErrors } =
    useFormFieldErrors<"motivo" | "motivo_sat">();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [reconfirmNotice, setReconfirmNotice] = useState<string | null>(null);
  const cfdiNotice = getInvoiceCancelCfdiNotice(shown);
  const cancellationRequested = isInvoiceCfdiCancellationRequested(shown);
  const motivoId = `invoice-cancel-motivo-${shown.id}`;
  const motivoHelpId = `${motivoId}-help`;
  const reachesSat = willInvoiceCancelReachSat(shown);
  const lockedMotivoSat = getInvoiceLockedSatCancelMotive(shown);
  const effectiveMotivoSat = lockedMotivoSat ?? motivoSat;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = CancelReasonFormSchema.safeParse({ motivo });
    const missingMotivoSat = reachesSat && effectiveMotivoSat === null;
    if (missingMotivoSat) setClientFieldError("motivo_sat", MOTIVO_SAT_REQUIRED_MESSAGE);
    if (!parsed.success) {
      setClientFieldError("motivo", parsed.error.issues[0]?.message ?? "Motivo inválido");
    }
    if (!parsed.success || missingMotivoSat) return;
    clearServerErrors();
    setSubmitError(null);
    setReconfirmNotice(null);
    onSubmit(
      {
        motivo: parsed.data.motivo,
        motivoSat: reachesSat ? effectiveMotivoSat : null,
        shownStamped: isInvoiceStamped(shown),
        shownRequested: cancellationRequested,
      },
      {
        onNeedsConfirmation: (fresh) => {
          setShown(fresh);
          // Lo que cambió: el timbrado, la solicitud o, si no, el motivo fijo.
          setReconfirmNotice(
            !isInvoiceStamped(shown)
              ? STAMPED_SINCE_OPENED_MESSAGE
              : !cancellationRequested && isInvoiceCfdiCancellationRequested(fresh)
                ? REQUESTED_SINCE_OPENED_MESSAGE
                : SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE,
          );
        },
        onError: setSubmitError,
        onMotivoError: (message) => setServerFieldError("motivo", message),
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
          id={`invoice-cancel-motivo-sat-${shown.id}`}
          value={motivoSat}
          lockedMotive={lockedMotivoSat}
          disabled={isPending}
          error={getError("motivo_sat")?.message ?? null}
          onChange={(next) => {
            setMotivoSat(next);
            clearFieldErrors("motivo_sat");
          }}
        />
      )}
      <FormTextarea
        id={motivoId}
        label="Motivo"
        aria-describedby={motivoHelpId}
        name="motivo"
        rows={3}
        placeholder="Explica por qué se cancela la factura"
        value={motivo}
        maxLength={CANCEL_REASON_MAX}
        disabled={isPending}
        error={getError("motivo")}
        onChange={(event) => {
          setMotivo(event.target.value);
          clearFieldErrors("motivo");
        }}
      />
      <p id={motivoHelpId} className="-mt-2 ml-1 text-xs text-slate-500 dark:text-slate-400">
        Queda como motivo de la cancelación; no se envía al SAT. Máximo {CANCEL_REASON_MAX} caracteres.
      </p>
      {/* Los pasos de una factura con documentos vigentes van como lista. */}
      <FormErrorBanner message={invoiceCancelErrorContent(submitError)} />
      <div className="flex justify-end gap-3 pt-1">
        <FormCancelButton label="Volver" onClick={onClose} disabled={isPending} />
        <FormSubmitButton
          isPending={isPending}
          loadingLabel="Cancelando…"
          className="bg-red-600! hover:bg-red-700! focus:ring-red-500!"
        >
          Cancelar factura
        </FormSubmitButton>
      </div>
    </form>
  );
}
