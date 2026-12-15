"use client";

import { createRowActionsContext } from "@/src/hooks/createRowActionsContext";
import type { FinanceWriteState } from "@/src/utils/financeWrite";

export interface CreditNoteRowActionsContextValue {
  /** Abre el detalle. Los diálogos viven en `CreditNoteList`, no en la celda. */
  onViewDetail: (id: number) => void;
  onEmitir: (id: number) => void;
  onCancel: (id: number) => void;
  /** "Cancelar CFDI ante el SAT" de una nota ya `Cancelada` (nucleo-erp#1885). */
  onCancelCfdi: (id: number) => void;
  onDelete: (id: number) => void;
  /**
   * Estado de escritura de Finanzas (`getFinanceWriteState`). Sin el permiso,
   * "Emitir nota", "Cancelar nota", "Cancelar CFDI ante el SAT" y "Eliminar
   * borrador" se muestran
   * deshabilitados con su motivo.
   */
  write: FinanceWriteState;
}

const { Provider, useRowActionsContext } =
  createRowActionsContext<CreditNoteRowActionsContextValue>("CreditNoteFolioCell", "CreditNoteList");

/** Callbacks del menú de fila (`CreditNoteColumns`); ver `createRowActionsContext`. */
export const CreditNoteRowActionsProvider = Provider;
export const useCreditNoteRowActionsContext = useRowActionsContext;
