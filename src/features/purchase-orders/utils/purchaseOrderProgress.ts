import type { PurchaseOrder } from "../interfaces/purchase-order.interface";

export interface PurchaseOrderProgress {
  recibidas: number;
  solicitadas: number;
  /** 0–100, tal como lo calcula el backend. */
  pct: number;
  /**
   * La OC se dio por terminada sin recibir todo (`saldo_cerrado`): lo que falta
   * ya no se va a recibir, así que el avance no se pinta como trabajo pendiente
   * ("10 / 20 · Saldo cerrado" en lugar del porcentaje, EC-1088).
   */
  saldoCerrado: boolean;
}

/**
 * Progreso de recepción de una OC, leído de lo que calcula el backend
 * (`piezas_recibidas`, `progreso_pct`). No se recalcula aquí: el backend
 * excluye las recepciones canceladas. `null` si la respuesta aún no trae los
 * campos, para no pintar un 0 % que no es cierto.
 */
export const getPurchaseOrderProgress = (
  order: Pick<PurchaseOrder, "total_piezas" | "piezas_recibidas" | "progreso_pct" | "saldo_cerrado">,
): PurchaseOrderProgress | null => {
  if (order.piezas_recibidas == null || order.progreso_pct == null) return null;
  const recibidas = Number(order.piezas_recibidas);
  if (Number.isNaN(recibidas)) return null;
  const pct = Math.max(0, Math.min(100, Math.round(order.progreso_pct)));
  return { recibidas, solicitadas: order.total_piezas, pct, saldoCerrado: order.saldo_cerrado === true };
};

/**
 * Color de la barra: verde completa, azul en curso, gris neutro con el saldo
 * cerrado (terminada, sin nada pendiente que esperar).
 */
export const progressBarClass = (pct: number, saldoCerrado = false) =>
  saldoCerrado ? "bg-slate-400 dark:bg-slate-500" : pct >= 100 ? "bg-emerald-500" : "bg-sky-500";

/**
 * Ancho de la barra: con el saldo cerrado se llena (la OC ya no espera nada),
 * en gris por `progressBarClass`; el texto sigue diciendo cuánto llegó.
 */
export const progressBarWidth = (progress: Pick<PurchaseOrderProgress, "pct" | "saldoCerrado">) =>
  `${progress.saldoCerrado ? 100 : progress.pct}%`;

/**
 * `aria-valuetext` de la barra: con el saldo cerrado la barra se pinta llena
 * pero `aria-valuenow` sigue siendo lo recibido, así que se anuncia lo que dice
 * el texto visible ("Saldo cerrado, 10 de 20"). `undefined` en el caso normal:
 * basta el porcentaje.
 */
export const progressValueText = (
  progress: Pick<PurchaseOrderProgress, "recibidas" | "solicitadas" | "saldoCerrado">,
  formatQuantity: (value: number) => string,
) =>
  progress.saldoCerrado
    ? `Saldo cerrado, ${formatQuantity(progress.recibidas)} de ${formatQuantity(progress.solicitadas)}`
    : undefined;

/** Lo que va tras "recibidas / solicitadas ·": el porcentaje o "Saldo cerrado". */
export const progressSuffix = (progress: Pick<PurchaseOrderProgress, "pct" | "saldoCerrado">) =>
  progress.saldoCerrado ? "Saldo cerrado" : `${progress.pct}%`;
