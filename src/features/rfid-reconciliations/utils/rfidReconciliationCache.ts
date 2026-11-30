import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { DOCUMENT_AUDIT_QUERY_KEY } from "@/src/features/document-audit/hooks/useDocumentAuditList";
import { mergeCachedRecord, patchCachedRowById, pickPresentFields } from "@/src/utils/cachedRows";
import { serverTableListPrefix } from "@/src/utils/serverTableParams";
import type { RfidReconciliationRow } from "../interfaces/rfid-reconciliation.interface";
import {
  RFID_RECONCILIATIONS_KEY,
  rfidReconciliationDetailQueryKey,
  rfidReconciliationReadsQueryKey,
} from "../constants/rfidReconciliations";
import type { RfidReadsBlock } from "./rfidReadBlocks";

/** Campos de estatus que `aceptar/` y `cancelar/` responden y se escriben en caché. */
export const RFID_RECONCILIATION_STATUS_FIELDS = [
  "estatus",
  "estatus_label",
  "aceptado_por",
  "aceptado_por_nombre",
  "fecha_aceptacion",
  "motivo_cancelacion",
  "fecha_cancelacion",
  "cancelado_por",
  "cancelado_por_nombre",
  "updated_at",
] as const satisfies readonly (keyof RfidReconciliationRow)[];

/**
 * Escribe el estatus que respondió una acción en cada listado y en el detalle
 * en caché ANTES de invalidar (EC-927): un refetch fallido no deja la fila
 * ofreciendo "Aceptar" o "Cancelar" otra vez. Solo los campos de estatus que
 * trae la respuesta (nunca los totales); best-effort, no lanza.
 */
export const applyRfidReconciliationStatus = async (
  queryClient: QueryClient,
  id: number,
  result: unknown,
) => {
  const values = pickPresentFields<RfidReconciliationRow>(result, RFID_RECONCILIATION_STATUS_FIELDS);
  if (values.estatus === undefined) return;
  await patchCachedRowById<RfidReconciliationRow>(queryClient, RFID_RECONCILIATIONS_KEY, id, (row) => ({
    ...row,
    ...values,
  }));
  await mergeCachedRecord(queryClient, rfidReconciliationDetailQueryKey(id), id, values);
};

/**
 * Lo que cambia un encuadre: sus listados, detalles y el onboarding
 * (`["rfid-reconciliations"]`) y la bitácora (`aceptar/` y `cancelar/` quedan
 * registrados). No toca inventario, recepciones ni las lecturas
 * (`RFID_RECONCILIATION_READS_KEY`). Sin esperarse.
 */
export const refreshAfterRfidReconciliationChange = (queryClient: QueryClient) => {
  void queryClient.invalidateQueries({ queryKey: RFID_RECONCILIATIONS_KEY });
  void queryClient.invalidateQueries({ queryKey: DOCUMENT_AUDIT_QUERY_KEY });
};

/**
 * Después de cada tanda: solo el detalle, no el listado. Una relectura anterior
 * que siga en vuelo se cancela, así que el detalle deja de estar invalidado
 * solo con datos pedidos después de la tanda (`detailFreshness`).
 */
export const refreshDetailAfterReads = (queryClient: Pick<QueryClient, "invalidateQueries">, id: number) => {
  void queryClient.invalidateQueries({ queryKey: rfidReconciliationDetailQueryKey(id), exact: true });
};

/**
 * Relee las lecturas desde el final: solo el bloque más reciente, en una
 * petición. Invalidar sin más repetiría, uno por uno, todos los bloques
 * cargados; "Cargar más" sigue desde el nuevo.
 *
 * Antes cancela lo que esté en vuelo: invalidar no reinicia una carga INICIAL
 * (sin datos todavía), y esa pudo salir antes de guardarse lo que se quiere leer.
 */
export const refreshReadsFromEnd = async (queryClient: QueryClient, id: number) => {
  const queryKey = rfidReconciliationReadsQueryKey(id);
  await queryClient.cancelQueries({ queryKey, exact: true });
  queryClient.setQueryData<InfiniteData<RfidReadsBlock, number | null>>(
    queryKey,
    (data) => data && { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
  );
  void queryClient.invalidateQueries({ queryKey, exact: true });
};

/**
 * ¿Los totales en pantalla son de esta apertura y de después del último envío?
 * - `current`: sí.
 * - `refreshing`: no, y se están releyendo.
 * - `stale`: no: la relectura falló (o no hay red). Hay que volver a pedirla.
 *
 * Después del último envío: sale de `isInvalidated`. Cada envío invalida el
 * detalle al terminar y solo una relectura correcta lo limpia. También vale si
 * el detalle se cerró y se volvió a abrir.
 *
 * De esta apertura: `updatesAtOpen` es el `dataUpdateCount` al abrir, que solo
 * sube con una respuesta correcta. Sin esto valdrían totales en caché de antes,
 * y otro equipo pudo leer mientras tanto.
 */
export type DetailFreshness = "current" | "refreshing" | "stale";

export const detailFreshness = (
  queryClient: Pick<QueryClient, "getQueryState">,
  id: number,
  updatesAtOpen: number,
): DetailFreshness => {
  const state = queryClient.getQueryState(rfidReconciliationDetailQueryKey(id));
  if (state?.data !== undefined && !state.isInvalidated && state.dataUpdateCount > updatesAtOpen) return "current";
  return state?.fetchStatus === "fetching" ? "refreshing" : "stale";
};

/**
 * Al pausar la lectura o cerrar el detalle: el listado (sus totales cambiaron),
 * una sola vez, en vez de releerlo con cada tanda.
 */
export const refreshListAfterReading = (queryClient: Pick<QueryClient, "invalidateQueries">) => {
  void queryClient.invalidateQueries({ queryKey: serverTableListPrefix(RFID_RECONCILIATIONS_KEY) });
};
