import { moneyToCents } from "@/src/utils/moneyCents";
import type { NotaCredito } from "../interfaces/credit-note.interface";

/**
 * Desglose de una nota YA GUARDADA (EC-1012). Desde nucleo-erp#1549 el backend
 * exige `|subtotal + impuestos − total| ≤ 0.01` al crear, al editar importes o
 * estatus y en `timbrar/`. Las notas guardadas antes de esa regla pueden no
 * cuadrar (p. ej. solo `total`, con subtotal e impuestos en `0.00`): un
 * borrador así ya no se puede emitir y una emitida sin timbrar ya no se puede
 * timbrar. Se detecta aquí, con la misma tolerancia, para deshabilitar esas
 * acciones con la salida en vez de dejar que respondan 400.
 */

/** Tolerancia del backend, en centavos (`Decimal("0.01")`). */
const BREAKDOWN_TOLERANCE_CENTS = 1;

/**
 * `true` si `subtotal + impuestos` da `total` con la tolerancia del backend.
 * Un importe que no es un decimal válido no se juzga (`true`): el backend
 * siempre los manda bien formados y esta regla no debe bloquear por un dato
 * que no entiende.
 */
export const isCreditNoteBreakdownBalanced = (
  nota: Pick<NotaCredito, "subtotal" | "impuestos" | "total">,
): boolean => {
  const subtotal = moneyToCents(nota.subtotal);
  const impuestos = moneyToCents(nota.impuestos);
  const total = moneyToCents(nota.total);
  if (subtotal === null || impuestos === null || total === null) return true;
  return Math.abs(subtotal + impuestos - total) <= BREAKDOWN_TOLERANCE_CENTS;
};

/** Borrador descuadrado: emitirlo responde 400 y no hay edición de borradores. */
export const CREDIT_NOTE_UNBALANCED_DRAFT_REASON =
  "No se puede emitir: el subtotal más los impuestos de esta nota no suman su total. Elimina el borrador y captura la nota de nuevo.";

/** Emitida sin timbrar descuadrada: `timbrar/` responde 400 y sus importes ya no se editan. */
export const CREDIT_NOTE_UNBALANCED_EMITTED_REASON =
  "No se puede timbrar: el subtotal más los impuestos de esta nota no suman su total. Cancélala y emite una nueva.";

/**
 * Motivo por el que la acción pendiente de una nota descuadrada (Emitir para un
 * borrador, Timbrar para una emitida sin CFDI ni timbrado pendiente) no
 * procede, o `null`.
 */
export const getCreditNoteBreakdownBlockReason = (
  nota: Pick<
    NotaCredito,
    "estatus" | "subtotal" | "impuestos" | "total" | "cfdi_uuid" | "cfdi_pendiente"
  >,
): string | null => {
  if (isCreditNoteBreakdownBalanced(nota)) return null;
  if (nota.estatus === "Borrador") return CREDIT_NOTE_UNBALANCED_DRAFT_REASON;
  if (nota.estatus === "Emitida" && !nota.cfdi_uuid && !nota.cfdi_pendiente) {
    return CREDIT_NOTE_UNBALANCED_EMITTED_REASON;
  }
  return null;
};
