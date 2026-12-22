import type { Poliza } from "../interfaces/poliza.interface";
import { getPolizaOrigen, type PolizaOrigenSource } from "./polizaLabels";

/** Por qué no se cancela la contrapóliza de un documento. */
export const CONTRAPOLIZA_CANCEL_BLOCK_REASON =
  "Es la contrapóliza de una póliza generada por un documento: no se puede cancelar.";

/**
 * Por qué una póliza no se puede cancelar desde Pólizas, o `null` si se puede
 * (EC-1162). Es la regla de `cancelar/` en el backend (nucleo-erp#1942): con
 * `origen_tipo` responde 400 en `estatus`, porque se cancela con su documento.
 *
 * Una contrapóliza (`poliza_reversa_de`) hereda el origen de su original, pero
 * cancelar el documento no la cancela: lleva su propio motivo, que no dice cómo
 * está el documento (pudo seguir vigente). La de una póliza manual no tiene
 * origen y el backend sí la cancela.
 *
 * No mira el estatus ni los permisos: eso lo decide quien ofrece la acción.
 */
export const getPolizaCancelBlockReason = (poliza: PolizaOrigenSource): string | null => {
  if (!poliza.origen_tipo) return null;
  if (poliza.poliza_reversa_de !== null) return CONTRAPOLIZA_CANCEL_BLOCK_REASON;
  return `La generó un documento (${getPolizaOrigen(poliza).fullLabel}): para cancelarla, cancela ese documento.`;
};

/**
 * Qué significa el estatus de la póliza, para su detalle. Solo dice que
 * cancelarla genera una contrapóliza si de verdad se puede cancelar.
 */
export const getPolizaEstatusNote = (poliza: PolizaOrigenSource & Pick<Poliza, "estatus">): string => {
  if (poliza.estatus === "Contabilizada") {
    const effect =
      getPolizaCancelBlockReason(poliza) ?? "Cancelarla genera una contrapóliza que la revierte.";
    return `Esta póliza está contabilizada: su asiento forma parte de la contabilidad y ya no puede eliminarse. ${effect}`;
  }
  return poliza.estatus === "Borrador"
    ? "Este borrador todavía no forma parte de la contabilidad. Para contabilizarlo, los cargos deben igualar a los abonos."
    : "Esta póliza está cancelada. Si estaba contabilizada, su cancelación generó una contrapóliza que revierte el asiento.";
};
