"use client";

import { useMutationState } from "@tanstack/react-query";
import { createRowActionsContext } from "@/src/hooks/createRowActionsContext";
import type { FinanceCancelState, FinanceWriteState } from "@/src/utils/financeWrite";
import type { FacturaProveedorBase } from "../interfaces/supplier-invoice.interface";
import {
  uploadSupplierInvoicePdfMutationKey,
  type UploadSupplierInvoicePdfVariables,
} from "./useUploadSupplierInvoicePdf";
import { downloadSupplierInvoiceMergedPdfMutationKey } from "./useDownloadSupplierInvoiceMergedPdf";

// ─── Contexto para el menú de fila ────────────────────────────────────────────
// Callbacks y "en vuelo" llegan al menú por contexto, NO por la factoría de
// columnas: cambiarlos crearía funciones `cell` nuevas y React remontaría todas
// las celdas (se cerraría el menú abierto de otra fila al empezar o terminar
// una subida o descarga). Los callbacks reciben el id: la vista resuelve la
// fila VIVA. Mismo patrón que `useAbsenceRowActions`.

export interface SupplierInvoiceRowActionsContextValue {
  onViewDetail: (id: number) => void;
  onEdit: (id: number) => void;
  onRegistrar: (id: number) => void;
  /** "Cancelar factura" con motivo: solo una `Registrada` (EC-950). */
  onCancel: (id: number) => void;
  /** "Eliminar borrador" (`DELETE`): solo un `Borrador` (EC-950). */
  onDelete: (id: number) => void;
  /** Adjuntar o reemplazar el PDF del proveedor (la vista decide si confirma antes). */
  onAttachPdf: (id: number) => void;
  onDownloadMergedPdf: (id: number) => void;
  /** Ids con una subida de PDF en vuelo (`usePendingSupplierInvoicePdfIds`, calculado en la lista). */
  uploadingIds: number[];
  /** Ids con una descarga del documento fusionado en vuelo. */
  downloadingIds: number[];
  /**
   * Estado de escritura de Finanzas (`getFinanceWriteState`). Sin el
   * permiso, adjuntar/reemplazar el PDF, "Editar", "Registrar" y "Eliminar
   * borrador" se muestran deshabilitados con su motivo.
   */
  write: FinanceWriteState;
  /**
   * Estado de la cancelación (`getFinanceCancelState`: escritura más
   * `CANCELAR-FIN-PAGOS`, EC-950) para "Cancelar factura".
   */
  cancel: FinanceCancelState;
}

const { Provider, useRowActionsContext } =
  createRowActionsContext<SupplierInvoiceRowActionsContextValue>(
    "SupplierInvoiceFolioCell",
    "SupplierInvoiceList",
  );

/** Callbacks y "en vuelo" del menú de fila (`SupplierInvoiceFolioCell`); ver `createRowActionsContext`. */
export const SupplierInvoiceRowActionsProvider = Provider;
export const useSupplierInvoiceRowActionsContext = useRowActionsContext;

type PendingPdfMutation = { kind: "upload" | "download"; id: number };

const UPLOAD_KEY = uploadSupplierInvoicePdfMutationKey[0];
const DOWNLOAD_KEY = downloadSupplierInvoiceMergedPdfMutationKey[0];

/**
 * Ids de factura con una subida o descarga EN CURSO, leídos de la
 * `MutationCache` (una instancia de `useMutation` solo recuerda su última
 * llamada). UNA suscripción, llamada una vez en `SupplierInvoiceList`; llega a
 * cada menú y al detalle por el contexto / props.
 */
export function usePendingSupplierInvoicePdfIds(): {
  uploadingIds: number[];
  downloadingIds: number[];
} {
  const pending = useMutationState<PendingPdfMutation | null>({
    filters: {
      status: "pending",
      predicate: (mutation) => {
        const key = mutation.options.mutationKey?.[0];
        return key === UPLOAD_KEY || key === DOWNLOAD_KEY;
      },
    },
    select: (mutation) => {
      const key = mutation.options.mutationKey?.[0];
      if (key === UPLOAD_KEY) {
        const variables = mutation.state.variables as UploadSupplierInvoicePdfVariables;
        return { kind: "upload", id: variables.factura.id };
      }
      if (key === DOWNLOAD_KEY) {
        return { kind: "download", id: (mutation.state.variables as FacturaProveedorBase).id };
      }
      return null;
    },
  });

  return {
    uploadingIds: pending.filter((p) => p?.kind === "upload").map((p) => p!.id),
    downloadingIds: pending.filter((p) => p?.kind === "download").map((p) => p!.id),
  };
}
