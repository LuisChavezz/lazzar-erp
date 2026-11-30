import { safeParseAmount } from "@/src/utils/formatCurrency";
import type { DetailFreshness } from "./rfidReconciliationCache";
import type { RfidReadQueueStatus } from "./rfidReadQueueCore";
import type {
  RfidReconciliationEstatus,
  RfidReconciliationSummary,
  RfidReconciliationTotals,
} from "../interfaces/rfid-reconciliation.interface";

/**
 * Cuadre del encuadre a partir de sus RENGLONES. `total_leido` cuenta también
 * las lecturas sin asignar (EPC no registrado, otro producto), y `completo`,
 * que ya es por renglón (nucleo-erp#1464), no descarta lo leído de más ni lo
 * sin asignar. Aquí lo leído es solo lo que sumó a un renglón, lo sin asignar
 * va aparte y lo de más tampoco cuadra.
 *
 * - `diferencia`: Σ esperado − Σ leído por renglón.
 * - `cuadra`: ningún renglón con diferencia y nada sin asignar (dos renglones
 *   que se compensan no cuadran).
 */
export const reconciliationBalance = (resumen: Pick<RfidReconciliationSummary, "detalle" | "total_sin_asignar">) => {
  let esperado = 0;
  let leido = 0;
  let renglonesConDiferencia = 0;
  for (const line of resumen.detalle) {
    esperado += safeParseAmount(line.esperado);
    leido += safeParseAmount(line.leido);
    if (safeParseAmount(line.diferencia) !== 0) renglonesConDiferencia += 1;
  }
  const sinAsignar = safeParseAmount(resumen.total_sin_asignar);
  return {
    esperado,
    leido,
    sinAsignar,
    diferencia: esperado - leido,
    renglonesConDiferencia,
    cuadra: renglonesConDiferencia === 0 && sinAsignar === 0,
  };
};

/**
 * Lo mismo con los totales de la fila del listado, que no trae renglones:
 * leído asignado = `total_leido` − `total_sin_asignar`. No ve dos renglones que
 * se compensan; para eso está el detalle.
 */
export const rowBalance = (row: Pick<RfidReconciliationTotals, "total_esperado" | "total_leido" | "total_sin_asignar">) => {
  const esperado = safeParseAmount(row.total_esperado);
  const sinAsignar = safeParseAmount(row.total_sin_asignar);
  const leido = safeParseAmount(row.total_leido) - sinAsignar;
  return { esperado, leido, sinAsignar, cuadra: leido === esperado && sinAsignar === 0 };
};

/**
 * ¿Se puede aceptar ya? Solo un encuadre PENDIENTE, con la lectura en pausa, sin
 * nada por enviar y con los totales de esta apertura y de después del último
 * envío: así la confirmación muestra los totales finales y ninguna lectura llega después de
 * aceptar (el backend la rechazaría).
 *
 * - Una cola `failed` bloquea hasta reintentarla o descartarla.
 * - `busy`: un sondeo de la antena en vuelo (puede traer lecturas aunque ya se
 *   haya pausado) o un envío en vuelo, también de antes de reabrir el detalle.
 * - `canRefresh`: la relectura falló; se ofrece "Actualizar totales".
 */
export const acceptAvailability = ({
  estatus,
  reading,
  pending,
  queueStatus,
  busy,
  freshness,
}: {
  estatus: RfidReconciliationEstatus;
  reading: boolean;
  pending: number;
  queueStatus: RfidReadQueueStatus;
  busy: boolean;
  freshness: DetailFreshness;
}): { allowed: boolean; reason: string | null; canRefresh: boolean } => {
  const blocked = (reason: string | null, canRefresh = false) => ({ allowed: false, reason, canRefresh });
  if (estatus !== "PENDIENTE") return blocked(null);
  if (queueStatus === "failed") return blocked("Reintenta o descarta las lecturas por enviar.");
  if (reading) return blocked("Pausa la lectura para aceptar.");
  if (pending > 0 || busy) return blocked("Espera a que terminen de enviarse las lecturas.");
  if (freshness === "refreshing") return blocked("Actualizando totales…");
  if (freshness === "stale") return blocked("No se pudieron actualizar los totales.", true);
  return { allowed: true, reason: null, canRefresh: false };
};

/** Lo que cambia la lectura con la antena en el detalle. */
export type CaptureEvent = "start" | "pause" | "cancel-opened" | "dialog-closed";

/**
 * Estado de la lectura tras un evento. Todo menos `start` la apaga: pausar,
 * abrir "Cancelar" (ninguna lectura contra un encuadre que se cancela) y cerrar
 * el detalle. El listado se relee una vez cuando la lectura se apaga, y siempre
 * al cerrar el detalle. Una cola detenida también la apaga (`isCapturing`).
 */
export const nextCaptureState = (
  reading: boolean,
  event: CaptureEvent,
): { reading: boolean; refreshList: boolean } => {
  if (event === "start") return { reading: true, refreshList: false };
  return { reading: false, refreshList: reading || event === "dialog-closed" };
};

/**
 * ¿Se está leyendo? Con la cola detenida ya no, aunque nadie haya pausado: si
 * no, "Aceptar" pediría pausar sin botón de pausa.
 */
export const isCapturing = (reading: boolean, queueStatus: RfidReadQueueStatus): boolean =>
  reading && queueStatus !== "stopped";

/**
 * ¿Se muestra el panel de lectura? Mientras el encuadre acepte lecturas y, si
 * dejó de aceptarlas a media captura (se aceptó o canceló en otro lado),
 * mientras quede algo por resolver o por ver: sin esto el panel desaparecería
 * con las lecturas pendientes y la lista de las que no se enviaron.
 */
export const showsScanPanel = (
  canScan: boolean,
  queue: { pending: number; status: RfidReadQueueStatus },
): boolean => canScan || queue.pending > 0 || queue.status === "stopped";
