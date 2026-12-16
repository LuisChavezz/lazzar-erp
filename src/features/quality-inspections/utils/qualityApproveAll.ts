import { isSplittableIntoQualitySteps, toScaledUnits, unitsToQualityString } from "./qualityQuantities";
import type { QualityInspectionLineValues } from "../schemas/quality-inspection.schema";

/** "12.00" → "12"; "12.50" → "12.5": se lee mejor y el schema lo acepta igual. */
export const sinCeros = (v: string) =>
  (v.includes(".") ? v.replace(/0+$/, "").replace(/\.$/, "") : v) || "0";

/** Recibida en el formato de Calidad (2 decimales), o `null` si no se puede repartir. */
export const recibidaComoCalidad = (recibida: string): string | null => {
  const units = toScaledUnits(recibida);
  return units !== null && isSplittableIntoQualitySteps(units)
    ? sinCeros(unitsToQualityString(units))
    : null;
};

/**
 * El renglón aprobado completo, como «Aprobar todo (liberado)»: aprobada = lo
 * recibido, rechazada 0, `liberado`. `null` si lo recibido trae más de 2
 * decimales: ese renglón no se puede inspeccionar desde aquí y el schema lo dice.
 */
export const approveLine = (line: QualityInspectionLineValues): QualityInspectionLineValues | null => {
  const total = recibidaComoCalidad(line.cantidad_recibida);
  return total === null
    ? null
    : { ...line, cantidad_aprobada: total, cantidad_rechazada: "0", resultado: "liberado" };
};

/**
 * Renglones con «Auditoría externa» marcada: el mismo llenado de «Aprobar
 * todo», más el motivo de rechazo vacío (no hay nada rechazado y el backend lo
 * guardaría igual). Un renglón que no se puede aprobar queda como estaba, y el
 * schema muestra por qué.
 */
export const applyAuditoriaExterna = (
  lineas: readonly QualityInspectionLineValues[],
): QualityInspectionLineValues[] =>
  lineas.map((line) => {
    const approved = approveLine(line);
    return approved ? { ...approved, motivo_rechazo: "" } : line;
  });
