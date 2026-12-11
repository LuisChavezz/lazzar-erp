"use client";

import dynamic from "next/dynamic";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { MainDialog } from "@/src/components/MainDialog";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useIsRecordMutating } from "@/src/hooks/useIsRecordMutating";
import { isRecordMutating } from "@/src/utils/mutationRecordId";
import {
  canAcceptQuoteChanges as canAcceptOperationsQuoteChangesStatus,
  canManageQuoteAuthorization as canManageOperationsQuoteAuthorization,
} from "../../quotes/utils/quoteStatusRules";
import { QuoteDetailsLoadingSkeleton } from "../../quotes/components/QuoteDetailsLoadingSkeleton";
import {
  acceptChangesOperationsQuoteMutationKey,
  useAcceptChangesOperationsQuote,
} from "../hooks/useAcceptChangesOperationsQuote";
import {
  approveOperationsQuoteMutationKey,
  useApproveOperationsQuote,
} from "../hooks/useApproveOperationsQuote";
import {
  rejectChangesOperationsQuoteMutationKey,
  useRejectChangesOperationsQuote,
} from "../hooks/useRejectChangesOperationsQuote";
import type { OperationsQuote } from "../interfaces/operations-quote.interface";
import { getListRowMontosError } from "../utils/operationsQuoteMontos";
import type { OperationsQuoteRowAction } from "./OperationsQuoteColumns";
import { RejectQuoteDialog } from "./RejectQuoteDialog";
import { getQuoteDialogStatusColor } from "@/src/features/quotes/constants/quoteStatus";
import { getQuoteClienteLabel } from "@/src/features/quotes/utils/quoteClienteLabel";
import { DIALOG_WIDTH_DETAIL } from "@/src/constants/dialogWidths";

const OperationsQuoteDetails = dynamic(
  () =>
    import("../../quotes/components/QuoteDetails").then(
      (mod) => mod.QuoteDetails
    ),
  {
    ssr: false,
    loading: () => (
      <QuoteDetailsLoadingSkeleton ariaLabel="Cargando detalle de cotización operativa" />
    ),
  }
);

export interface OperationsQuoteDialogState {
  kind: OperationsQuoteRowAction;
  /** La fila tal como estaba al pedir la acción. */
  operationsQuote: OperationsQuote;
}

interface OperationsQuoteActionDialogsProps {
  dialog: OperationsQuoteDialogState | null;
  onClose: () => void;
  /**
   * Filas de la página cargada de la tabla (`table.rows`, como
   * `QuoteRowActionDialogs`): para el color de estatus del encabezado de "Ver
   * detalles" (fila viva, o la foto si ya salió) y para el aviso de fila
   * desactualizada del rechazo (`RejectQuoteDialog.liveQuote`). La
   * elegibilidad de las demás acciones se evalúa sobre la foto, no aquí.
   */
  loadedRows: readonly OperationsQuote[];
}

/**
 * Diálogos de las acciones de fila de Mesa de Control (ver detalles,
 * autorizar, rechazar, aceptar/rechazar cambios), montados UNA vez en la vista
 * en lugar de dentro de cada celda: una celda se desmonta al ordenar, paginar,
 * filtrar o cuando la acción saca la fila del listado, y se llevaba el diálogo.
 *
 * La copia del registro se toma al ABRIR (`useDialogSession`) y cada diálogo
 * queda montado con `open` controlado, así anima al cerrar. Cerrar por
 * cualquier vía (confirmar, cancelar, Esc) limpia `dialog`, así que la
 * siguiente acción de fila siempre es una transición cerrado → abierto.
 */
export function OperationsQuoteActionDialogs({
  dialog,
  onClose,
  loadedRows,
}: OperationsQuoteActionDialogsProps) {
  const session = useDialogSession(dialog !== null, dialog);
  const snapshot = session.snapshot;
  const operationsQuote = snapshot
    ? (loadedRows.find((row) => row.id === snapshot.operationsQuote.id) ??
      snapshot.operationsQuote)
    : null;

  const queryClient = useQueryClient();
  const { mutate: authorizeOperationsQuote } = useApproveOperationsQuote();
  const { mutate: acceptChangesOperationsQuote } = useAcceptChangesOperationsQuote();
  const { mutate: rejectChangesOperationsQuote } = useRejectChangesOperationsQuote();
  const recordId = snapshot?.operationsQuote.id ?? null;
  // Los diálogos de confirmación siguen abiertos (`busy`) hasta que el backend
  // responde y se cierran en `onSettled`: con `closeOnConfirm`, Confirmar
  // seguía clicable durante la animación de salida y un doble clic mandaba
  // dos peticiones (EC-1087).
  const isAuthorizing = useIsRecordMutating(approveOperationsQuoteMutationKey, recordId);
  const isAcceptingChanges = useIsRecordMutating(acceptChangesOperationsQuoteMutationKey, recordId);
  const isRejectingChanges = useIsRecordMutating(rejectChangesOperationsQuoteMutationKey, recordId);

  if (!snapshot || !operationsQuote) return null;

  // Elegibilidad SOLO sobre la foto tomada al abrir: un cambio de estatus en
  // la fila viva no oculta el diálogo (lo dejaba con `dialog` sin limpiar y
  // la siguiente acción de fila ya no abría nada). Si la cotización se movió
  // por debajo, la respuesta de error del backend es la fuente de verdad.
  const snapshotEstatus = snapshot.operationsQuote.estatus;
  const canAuthorizeOperationsQuote =
    canManageOperationsQuoteAuthorization(snapshotEstatus);
  const canAcceptOperationsQuoteChanges = canAcceptOperationsQuoteChangesStatus(snapshotEstatus);
  const isOpen = (kind: OperationsQuoteRowAction) => dialog?.kind === kind;
  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };
  const { id } = snapshot.operationsQuote;

  switch (snapshot.kind) {
    case "view":
      return (
        <MainDialog
          key={session.id}
          open={isOpen("view")}
          onOpenChange={handleOpenChange}
          maxWidth={DIALOG_WIDTH_DETAIL}
          title={
            <DialogHeader
              title={`Detalles de la cotización #${id}`}
              subtitle={getQuoteClienteLabel(snapshot.operationsQuote)}
              statusColor={getQuoteDialogStatusColor(operationsQuote.estatus)}
            />
          }
        >
          <OperationsQuoteDetails quoteId={id} source="mesa-control" />
        </MainDialog>
      );
    case "authorize":
      return (
        <ConfirmDialog
          key={session.id}
          open={isOpen("authorize") && canAuthorizeOperationsQuote}
          onOpenChange={handleOpenChange}
          title="Autorizar cotización operativa"
          description={`¿Deseas autorizar la cotización #${id}?`}
          confirmColor="blue"
          closeOnConfirm={false}
          busy={isAuthorizing}
          confirmText={isAuthorizing ? "Autorizando..." : "Autorizar"}
          onConfirm={() => {
            if (!canAuthorizeOperationsQuote) return;
            // Candado síncrono: el `busy` llega un render tarde (EC-1087).
            if (isRecordMutating(queryClient, [approveOperationsQuoteMutationKey], id)) return;
            // Mismas reglas de montos que el backend revisa al autorizar
            // (EC-563, CO-03): se avisan aquí en vez de mandar una petición
            // que va a rechazar. Sobre la fila viva, la más reciente.
            const montosError = getListRowMontosError(operationsQuote);
            if (montosError) {
              toast.error(montosError);
              onClose();
              return;
            }
            authorizeOperationsQuote(id, { onSettled: onClose });
          }}
        />
      );
    case "reject":
      return (
        <RejectQuoteDialog
          key={session.id}
          open={isOpen("reject")}
          quote={snapshot.operationsQuote}
          // Fila viva de ESTA consulta (mesa de control solo trae 2 y 5): si
          // ya no está, se cerró por fuera y el diálogo avisa.
          liveQuote={loadedRows.find((row) => row.id === id) ?? null}
          onClose={onClose}
        />
      );
    case "acceptChanges":
      return (
        <ConfirmDialog
          key={session.id}
          open={isOpen("acceptChanges") && canAcceptOperationsQuoteChanges}
          onOpenChange={handleOpenChange}
          title="Aceptar cambios de la cotización operativa"
          description={`¿Deseas aceptar los cambios de la cotización #${id}?`}
          confirmText={isAcceptingChanges ? "Aceptando..." : "Aceptar cambios"}
          confirmColor="green"
          closeOnConfirm={false}
          busy={isAcceptingChanges}
          onConfirm={() => {
            if (!canAcceptOperationsQuoteChanges) return;
            if (isRecordMutating(queryClient, [acceptChangesOperationsQuoteMutationKey], id)) return;
            acceptChangesOperationsQuote(id, { onSettled: onClose });
          }}
        />
      );
    case "rejectChanges":
      return (
        <ConfirmDialog
          key={session.id}
          open={isOpen("rejectChanges") && canAcceptOperationsQuoteChanges}
          onOpenChange={handleOpenChange}
          title="Rechazar cambios de la cotización operativa"
          description={`¿Deseas rechazar los cambios de la cotización #${id}?`}
          confirmText={isRejectingChanges ? "Rechazando..." : "Rechazar cambios"}
          confirmColor="red"
          closeOnConfirm={false}
          busy={isRejectingChanges}
          onConfirm={() => {
            if (!canAcceptOperationsQuoteChanges) return;
            if (isRecordMutating(queryClient, [rejectChangesOperationsQuoteMutationKey], id)) return;
            rejectChangesOperationsQuote(id, { onSettled: onClose });
          }}
        />
      );
  }
}
