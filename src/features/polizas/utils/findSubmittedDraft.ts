import { toCents } from "@/src/features/accounts-receivable/schemas/register-pending-invoice.schema";
import type {
  CreatePolizaPayload,
  Poliza,
  PolizaDetalle,
} from "../interfaces/poliza.interface";

/**
 * Lo que se sabía ANTES de enviar el alta, para reconocer después el borrador
 * que dejó si el `POST` se quedó sin respuesta.
 *
 * - `existingDraftIds`: los borradores del usuario que YA existían justo antes
 *   del `POST` (`getOwnDraftIds`). El que buscamos no puede ser ninguno de ellos.
 * - `usuarioId`: el usuario de la sesión, que es quien queda en
 *   `usuario_creacion` (`perform_create` lo fija con `request.user`). `null` si
 *   la sesión no lo trae: entonces `existingDraftIds` trae los borradores de toda
 *   la empresa y basta con ellos.
 */
export interface SubmittedDraftBaseline {
  existingDraftIds: ReadonlySet<number>;
  usuarioId: number | null;
}

/** Los movimientos en el orden en que se capturaron (`orden` lo fija el alta). */
const byOrden = (lines: readonly PolizaDetalle[]) =>
  [...lines].sort(
    (a, b) =>
      (a.orden ?? Number.MAX_SAFE_INTEGER) - (b.orden ?? Number.MAX_SAFE_INTEGER) || a.id - b.id,
  );

/**
 * ¿Son estos movimientos los que se enviaron? Compara lo que el backend guarda
 * tal cual —cuenta, centro de costo, cargo y abono en centavos, posición—, no
 * los textos opcionales, que el servidor podría normalizar: un falso "no está"
 * invitaría a repetir un alta que sí se guardó.
 */
const sameLines = (
  saved: readonly PolizaDetalle[],
  sent: CreatePolizaPayload["poliza_detalles"],
) => {
  if (saved.length !== sent.length) return false;
  return byOrden(saved).every((line, index) => {
    const expected = sent[index];
    return (
      line.cuenta_contable === expected.cuenta_contable &&
      line.centro_costo === expected.centro_costo &&
      toCents(line.cargo) === toCents(expected.cargo) &&
      toCents(line.abono) === toCents(expected.abono)
    );
  });
};

/**
 * El borrador que dejó un alta que se quedó sin respuesta, si `polizas` (la
 * lista COMPLETA, sin filtros, leída DESPUÉS del `POST`) lo trae.
 *
 * El folio ya no sirve para esto: lo asigna el servidor (nucleo-erp#1573) y el
 * cliente no lo conoce hasta leer la respuesta que se perdió. Se reconoce por:
 *
 * 1. Es un `Borrador` que NO existía antes del `POST` (`existingDraftIds`). Con
 *    eso ninguna póliza anterior —por idéntica que sea— cuenta como esta.
 * 2. Lo dio de alta el usuario de la sesión (`usuario_creacion`): una póliza
 *    que otro usuario capture en ese momento nunca coincide.
 * 3. Su cabecera (tipo, sucursal, centro de costo, concepto) y sus movimientos
 *    son los que se enviaron.
 *
 * Lo único que podría confundirse es otra alta idéntica del MISMO usuario, en
 * otra pestaña, en el mismo instante; y aun así es el lado seguro, porque nunca
 * invita a repetir un alta que pudo guardarse. Si hay varias, la más reciente.
 */
export const findSubmittedDraft = (
  polizas: readonly Poliza[],
  payload: CreatePolizaPayload,
  { existingDraftIds, usuarioId }: SubmittedDraftBaseline,
): Poliza | undefined =>
  polizas
    .filter(
      (poliza) =>
        poliza.estatus === "Borrador" &&
        !existingDraftIds.has(poliza.id) &&
        (usuarioId === null || poliza.usuario_creacion === usuarioId) &&
        poliza.tipo === payload.tipo &&
        poliza.sucursal === payload.sucursal &&
        poliza.centro_costo === payload.centro_costo &&
        (poliza.concepto?.trim() || null) === payload.concepto &&
        sameLines(poliza.poliza_detalles, payload.poliza_detalles),
    )
    .reduce<Poliza | undefined>(
      (newest, poliza) => (newest && newest.id > poliza.id ? newest : poliza),
      undefined,
    );
