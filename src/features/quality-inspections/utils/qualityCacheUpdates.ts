import type { QueryClient } from "@tanstack/react-query";
import { RECEIPT_DETAIL_QUERY_KEY } from "@/src/features/receipts/hooks/useReceiptDetail";
import { invalidateStockQueries } from "@/src/features/stock/utils/invalidateStockQueries";
import { invalidatePreOrderSync } from "@/src/features/pre-orders/hooks/invalidatePreOrderSync";
import {
  QUALITY_INSPECTIONS_FILTROS_KEY,
  QUALITY_INSPECTIONS_KEY,
  QUALITY_INSPECTIONS_LIST_KEY,
  QUALITY_INSPECTIONS_RESUMEN_KEY,
} from "../constants/qualityInspectionsTable";
import { QUALITY_INSPECTION_ONBOARDING_KEY } from "../hooks/useQualityInspectionOnboarding";
import type { QualityInspectionsResumen } from "../interfaces/quality-inspection.interface";

/**
 * Fuera de Calidad, lo que cambia al inspeccionar una recepción y al revertir la
 * inspección (EC-947), que deshace lo mismo. El POST, en una sola transacción:
 * cierra la recepción (`CERRADA`), abona lo aprobado a `Existencia` +
 * `MovimientoInventario`, y recalcula el estatus de su OC/OP (lo rechazado
 * vuelve a quedar pendiente y puede reabrirla).
 */
const AFFECTED_QUERY_KEYS: readonly (readonly string[])[] = [
  // Estatus de la recepción: pestañas de WMS, regreso de maquila y Compras.
  ["receipts"],
  ["purchase-order-receipts"],
  // OC/OP de origen: estatus, picker de "Nueva recepción" y onboarding de OC.
  ["receipt-onboarding-data"],
  ["purchase-orders"],
  ["purchase-order-onboarding"],
  ["production-orders"],
  // El onboarding de surtido expone `existencia_*`/`maximo_picking_permitido`
  // por talla. Las vistas de existencias van aparte (`invalidateStockQueries`).
  ["picking-onboarding"],
];

/**
 * Lo común al inspeccionar y al revertir. De Calidad solo se pide el
 * onboarding. El historial y el detalle de la recepción (que el diálogo aún
 * observa al cerrarse) quedan viejos y se leen la próxima vez que se abran.
 *
 * Las pre-órdenes y necesidades también, sea cual sea el origen (EC-1139): con
 * una OC con necesidades se reparte lo recibido (`repartir_recepcion_oc`), la
 * existencia que entra o sale cambia los faltantes de las pre-órdenes, y la
 * reversa recalcula las Listas de la sucursal (`recalcular_listas`). Ninguna
 * respuesta dice si pasó.
 */
const invalidateAffected = (queryClient: QueryClient) => {
  for (const queryKey of [QUALITY_INSPECTION_ONBOARDING_KEY, ...AFFECTED_QUERY_KEYS]) {
    void queryClient.invalidateQueries({ queryKey });
  }
  for (const queryKey of [QUALITY_INSPECTIONS_KEY, RECEIPT_DETAIL_QUERY_KEY]) {
    void queryClient.invalidateQueries({ queryKey, refetchType: "none" });
  }
  void invalidatePreOrderSync(queryClient);
};

/** Cuántas veces ha cargado el contador: se toma ANTES del alta. */
export const qualityTotalVersion = (queryClient: QueryClient) =>
  queryClient.getQueryState(QUALITY_INSPECTIONS_RESUMEN_KEY)?.dataUpdateCount ?? 0;

/**
 * Después de registrar una inspección: de lo que está en pantalla solo se pide
 * el onboarding. El contador de "Inspeccionadas" suma la nueva (cada alta crea
 * una y `resumen/` cuenta todas) y se relee al abrir la pestaña.
 *
 * Antes se cancela el `resumen/` en curso, cuya respuesta pisaría la suma. Se
 * vuelve a pedir, en vez de sumar, si no había cargado o si cargó durante el
 * alta (`versionBefore`): ese total puede incluir ya la inspección nueva.
 */
export const refreshAfterQualityInspection = async (queryClient: QueryClient, versionBefore: number) => {
  await queryClient.cancelQueries({ queryKey: QUALITY_INSPECTIONS_RESUMEN_KEY });
  const resumen = queryClient.getQueryData<QualityInspectionsResumen>(QUALITY_INSPECTIONS_RESUMEN_KEY);
  const canAdd = resumen !== undefined && qualityTotalVersion(queryClient) === versionBefore;
  if (canAdd) {
    queryClient.setQueryData<QualityInspectionsResumen>(QUALITY_INSPECTIONS_RESUMEN_KEY, {
      ...resumen,
      inspeccionadas: resumen.inspeccionadas + 1,
    });
  }
  invalidateAffected(queryClient);
  if (!canAdd) void queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTIONS_RESUMEN_KEY });
  void invalidateStockQueries(queryClient);
};

/**
 * Un alta que se quedó sin respuesta, o lo que respondió su «Reintentar envío»
 * (`usePendingCreate`): la inspección pudo registrarse. Se relee todo lo que
 * mueve, con el historial y su contador (no se puede sumar a ciegas).
 */
export const refreshAfterPendingQualityInspection = (queryClient: QueryClient) => {
  invalidateAffected(queryClient);
  void queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTIONS_KEY });
  void invalidateStockQueries(queryClient);
};

/**
 * El alta falló porque la recepción ya no está pendiente (otra persona la
 * inspeccionó): sale de la bandeja y hay una inspección que el historial y su
 * contador no tienen. Esa otra inspección también movió las pre-órdenes y
 * necesidades (EC-1139).
 */
export const refreshAfterStaleReception = (queryClient: QueryClient) => {
  for (const queryKey of [QUALITY_INSPECTION_ONBOARDING_KEY, ["receipts"], QUALITY_INSPECTIONS_KEY]) {
    void queryClient.invalidateQueries({ queryKey });
  }
  void queryClient.invalidateQueries({ queryKey: RECEIPT_DETAIL_QUERY_KEY, refetchType: "none" });
  void invalidatePreOrderSync(queryClient);
};

/**
 * Después de revertir (o de que el backend diga que ya no procede): el
 * onboarding y el historial abierto, con las opciones de sus filtros (aparece
 * "Anulada") y su contador. La reversa no cambia el total, pero escribir la
 * fila (`patchCachedRowById`) cancela el `resumen/` en curso, y sin releerlo
 * podría no coincidir con el total de la tabla. Sin esperar los refetch, como `invalidateAfterWmsCancellation`: el diálogo
 * cierra en cuanto responde el backend y se escribe la caché. La mutación
 * compartida invalida además existencias y la bitácora.
 */
export const refreshAfterQualityRevert = (queryClient: QueryClient) => {
  invalidateAffected(queryClient);
  for (const queryKey of [
    QUALITY_INSPECTIONS_LIST_KEY,
    QUALITY_INSPECTIONS_FILTROS_KEY,
    QUALITY_INSPECTIONS_RESUMEN_KEY,
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
};
