import type { CreatePolizaPayload, Poliza } from "../interfaces/poliza.interface";

/**
 * El borrador que dejó un alta que se quedó sin respuesta, si `polizas` (la
 * lista COMPLETA, sin filtros) lo trae: `Borrador` con el mismo folio, tipo,
 * sucursal y concepto que se enviaron. El folio no es único por empresa, así
 * que se comparan también los demás campos de la cabecera. Aun así, otra póliza
 * idéntica capturada antes cuenta como esta: es el lado seguro, porque nunca
 * invita a repetir un alta que pudo guardarse.
 */
export const findSubmittedDraft = (
  polizas: readonly Poliza[],
  payload: Pick<CreatePolizaPayload, "folio" | "tipo" | "sucursal" | "concepto">,
): Poliza | undefined =>
  polizas.find(
    (poliza) =>
      poliza.estatus === "Borrador" &&
      poliza.folio?.trim().toUpperCase() === payload.folio &&
      poliza.tipo === payload.tipo &&
      poliza.sucursal === payload.sucursal &&
      (poliza.concepto?.trim() || null) === payload.concepto,
  );
