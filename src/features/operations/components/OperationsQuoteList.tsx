"use client";

import { useState } from "react";
import { useMutationState } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { MESA_CONTROL_LIST } from "@/src/features/operations/constants/listHeight";
import { selectMutationRecordId } from "@/src/utils/mutationRecordId";
import { acceptChangesOperationsQuoteMutationKey } from "../hooks/useAcceptChangesOperationsQuote";
import { approveOperationsQuoteMutationKey } from "../hooks/useApproveOperationsQuote";
import { rejectChangesOperationsQuoteMutationKey } from "../hooks/useRejectChangesOperationsQuote";
import { rejectOperationsQuoteMutationKey } from "../hooks/useRejectOperationsQuote";
import { useOperationsQuotesTable } from "../hooks/useOperationsQuotesTable";
import type { OperationsQuote } from "../interfaces/operations-quote.interface";
import {
  OperationsQuoteActionDialogs,
  type OperationsQuoteDialogState,
} from "./OperationsQuoteActionDialogs";
import {
  getOperationsQuoteColumns,
  OperationsQuoteRowActionsProvider,
  type OperationsQuoteRowAction,
  type OperationsQuoteRowBusy,
} from "./OperationsQuoteColumns";

// A nivel de módulo: una referencia estable entre renders.
const operationsQuoteColumns = getOperationsQuoteColumns();

/** Ids de cotización con una mutación `mutationKey` pendiente. */
function usePendingQuoteIds(mutationKey: readonly unknown[]): number[] {
  return useMutationState({
    filters: { mutationKey: [...mutationKey], status: "pending" },
    select: selectMutationRecordId,
  });
}

/**
 * Listado de cotizaciones de Mesa de Control en MODO SERVIDOR
 * (`useOperationsQuotesTable`, EC-1073): búsqueda, filtros de encabezado,
 * orden y página los resuelve el backend y viven en la URL, así que la página
 * lo envuelve en `<Suspense>`. El dashboard sigue leyendo el listado completo
 * (`useOperationsQuotes`).
 */
export const OperationsQuoteList = () => {
  const table = useOperationsQuotesTable();
  // Trabajo en curso por fila, leído UNA vez de la caché de mutaciones (las
  // mutaciones viven en los diálogos) y repartido a las celdas por contexto.
  const busy: OperationsQuoteRowBusy = {
    authorize: usePendingQuoteIds(approveOperationsQuoteMutationKey),
    reject: usePendingQuoteIds(rejectOperationsQuoteMutationKey),
    acceptChanges: usePendingQuoteIds(acceptChangesOperationsQuoteMutationKey),
    rejectChanges: usePendingQuoteIds(rejectChangesOperationsQuoteMutationKey),
  };
  const isAuthorizingOperationsQuote = busy.authorize.length > 0;
  const isRejectingOperationsQuote = busy.reject.length > 0;
  const isUpdatingOperationsQuoteStatus =
    isAuthorizingOperationsQuote || isRejectingOperationsQuote;
  // Acción pedida desde una celda (ver, autorizar, rechazar, aceptar/rechazar
  // cambios). El estado vive aquí, no en la fila: la acción puede sacar la fila
  // del listado y el diálogo sigue.
  const [dialog, setDialog] = useState<OperationsQuoteDialogState | null>(null);
  const requestAction = (kind: OperationsQuoteRowAction, operationsQuote: OperationsQuote) =>
    setDialog({ kind, operationsQuote });

  return (
    // Altura según la ventana (`listHeight.ts`): en pantallas altas la tabla
    // llena el panel y scrollea por dentro; en laptops mide ~7 filas y la
    // página scrollea.
    <OperationsQuoteRowActionsProvider value={{ requestAction, busy }}>
    <div className={`${MESA_CONTROL_LIST.panel} flex flex-col`}>
      <div className={MESA_CONTROL_LIST.region}>
      <DataTable
        columns={operationsQuoteColumns}
        {...table.tableProps}
        // Búsqueda del backend (`q`): OC, cliente (razón social, contacto o
        // RFC) y el número de cotización EXACTO si son solo dígitos.
        searchPlaceholder="Buscar por folio, OC, cliente, contacto o RFC..."
        // Identidad de la fila por registro, no por posición en la página.
        getRowId={(row) => String(row.id)}
        fillHeight
        fillHeightBodyClassName={MESA_CONTROL_LIST.body}
        isLoadingOverlay={isUpdatingOperationsQuoteStatus}
        loadingTitle={
          isRejectingOperationsQuote
            ? "Rechazando cotización operativa"
            : "Autorizando cotización operativa"
        }
        loadingMessage="Estamos actualizando el estado de la cotización operativa."
        emptyMessage="No hay cotizaciones por revisar"
        errorTitle="Error al cargar cotizaciones operativas"
        loadingAriaLabel="Cargando cotizaciones operativas"
      />
      </div>
      <OperationsQuoteActionDialogs
        dialog={dialog}
        onClose={() => setDialog(null)}
        loadedRows={table.rows}
      />
    </div>
    </OperationsQuoteRowActionsProvider>
  );
};