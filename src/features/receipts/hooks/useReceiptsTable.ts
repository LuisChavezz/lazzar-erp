"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  RECEIPT_TABLES,
  RECEIPTS_FILTROS_KEY,
  RECEIPTS_RESUMEN_KEY,
  receiptsTabKey,
  type ReceiptTab,
} from "../constants/receiptsTables";
import type { Receipt } from "../interfaces/receipt.interface";
import { getReceiptsFiltros, getReceiptsPage, getReceiptsResumen } from "../services/actions";
import { receiptsApiParams } from "../utils/receiptsApiParams";

// A nivel de módulo: una referencia estable entre renders.
const receiptsAdapter = limitOffsetAdapter<Receipt>();

/**
 * Una pestaña de Recepciones de WMS en MODO SERVIDOR: filtros, búsqueda, orden
 * y página en la URL, con el prefijo de la pestaña. La ruta la envuelve en
 * `<Suspense>` y quien la usa se monta con `key={tab}`: el borrador de la
 * búsqueda es de cada pestaña.
 */
export const useReceiptsTable = (tab: ReceiptTab) =>
  useServerTable({
    definition: RECEIPT_TABLES[tab],
    queryKey: receiptsTabKey(tab),
    queryFn: (params) => getReceiptsPage(receiptsApiParams(tab, params)),
    adapter: receiptsAdapter,
    toastId: `receipts-${tab}-refetch-error`,
    refetchErrorMessage: "No se pudieron actualizar las recepciones. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las recepciones.",
  });

/** Contadores de las pestañas: totales de la empresa, sin filtros. */
export const useReceiptsResumen = () =>
  useGuardedQuery(
    { queryKey: RECEIPTS_RESUMEN_KEY, queryFn: getReceiptsResumen },
    { toastId: "receipts-resumen-refetch-error" },
  );

/** Pedidos y proveedores con recepciones (los mismos en las tres pestañas), para los filtros. */
export const useReceiptsFiltros = () =>
  useGuardedQuery(
    { queryKey: RECEIPTS_FILTROS_KEY, queryFn: getReceiptsFiltros },
    { toastId: "receipts-filtros-refetch-error" },
  );
