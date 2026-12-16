import { toSendableDecimal } from "@/src/utils/decimal";
import { QUALITY_DECIMAL_PLACES } from "./qualityQuantities";
import type {
  QualityInspectionFormValues,
  QualityInspectionLineValues,
} from "../schemas/quality-inspection.schema";
import type {
  CreateQualityInspectionPayload,
  QualityResultado,
} from "../interfaces/quality-inspection.interface";

/**
 * ¿El renglón muestra el campo «Motivo del rechazo»? Algo rechazado o el
 * resultado `rechazo`. Lo usan el formulario (para pintarlo) y el payload: un
 * motivo que no se ve no se manda, aunque siga escrito en el formulario.
 */
export const showsMotivoRechazo = (
  line: Pick<QualityInspectionLineValues, "cantidad_rechazada" | "resultado">,
): boolean => (Number(line.cantidad_rechazada) || 0) > 0 || line.resultado === "rechazo";

/**
 * Cuerpo del POST a partir de los valores del formulario (ya validados por el
 * schema). Con «Auditoría externa» (EC-1122, nucleo-erp#1908) se agrega
 * `auditoria_externa: true` y `detalle` sigue yendo completo: los renglones ya
 * vienen llenos como «Aprobar todo (liberado)». Sin la casilla la llave se
 * omite y el cuerpo es el mismo de antes.
 */
export function buildQualityInspectionPayload(
  receptionId: number,
  value: QualityInspectionFormValues,
): CreateQualityInspectionPayload {
  const observaciones = value.observaciones.trim();
  return {
    recepcion: receptionId,
    inspector: value.inspector,
    ...(observaciones ? { observaciones } : {}),
    ...(value.auditoria_externa ? { auditoria_externa: true as const } : {}),
    detalle: value.lineas.map((line) => ({
      recepcion_detalle: line.recepcion_detalle,
      // El schema ya garantizó el formato: `toSendableDecimal` canoniza
      // ("12." → "12.00") y devuelve null solo para el campo vacío, que vale 0.
      cantidad_aprobada: toSendableDecimal(line.cantidad_aprobada, QUALITY_DECIMAL_PLACES) ?? "0.00",
      cantidad_rechazada:
        toSendableDecimal(line.cantidad_rechazada, QUALITY_DECIMAL_PLACES) ?? "0.00",
      resultado: line.resultado as QualityResultado,
      motivo_rechazo: showsMotivoRechazo(line) ? line.motivo_rechazo.trim() || null : null,
    })),
  };
}
