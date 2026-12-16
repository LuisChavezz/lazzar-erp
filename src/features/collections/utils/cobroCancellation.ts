import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { hasPermission } from "@/src/utils/permissions";
import { FINANCE_CANCEL_PERMISSION, FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import type { Cobro, CobroEstatus } from "../interfaces/collection.interface";
import { isCobroRepCancellable } from "./cobroRepCancellation";

/** Estatus desde los que se ofrece "Cancelar cobro". */
const CANCELLABLE_STATUSES: readonly CobroEstatus[] = ["Aplicado", "Borrador"];

export const COBRO_CANCEL_BLOCKED_BY_STATUS_MESSAGE = "Este cobro ya no se puede cancelar.";

export const COBRO_CANCEL_BLOCKED_BY_REP_MESSAGE =
  "El cobro tiene un REP timbrado: primero cancélalo ante el SAT con “Cancelar REP”, en la sección Complemento de pago.";

/**
 * `rep_uuid` sin `rep_facturama_id`: el REP bloquea la cancelación, pero
 * `cancelar-rep/` tampoco lo acepta, así que no se puede remitir a "Cancelar REP".
 */
export const COBRO_CANCEL_BLOCKED_BY_UNCANCELLABLE_REP_MESSAGE =
  "El cobro tiene un REP timbrado que no se puede cancelar desde aquí: contacta a soporte antes de cancelar el cobro.";

/** `rep_pendiente` sin id de Facturama: `cancelar-rep/` no lo acepta. */
export const COBRO_CANCEL_BLOCKED_BY_PENDING_REP_MESSAGE =
  "El timbrado del REP de este cobro no está confirmado con Facturama: contacta a soporte antes de cancelarlo.";

/**
 * `rep_pendiente` con id de Facturama (EC-1126): el REP pudo quedar vigente,
 * pero `cancelar-rep/` sí lo acepta, así que se remite a "Cancelar REP".
 */
export const COBRO_CANCEL_BLOCKED_BY_PENDING_CANCELLABLE_REP_MESSAGE =
  "El timbrado del REP de este cobro no está confirmado con Facturama: primero cancélalo ante el SAT con “Cancelar REP”, en la sección Complemento de pago.";

/**
 * REP cancelable (con UUID o con un timbrado pendiente) cuya cancelación ya se
 * solicitó ante el SAT (`rep_cancelacion_solicitada`): no se pide cancelarlo
 * como si nadie lo hubiera hecho, sino esperar al receptor y volver a cancelarlo.
 */
export const COBRO_CANCEL_BLOCKED_BY_REQUESTED_REP_CANCELLATION_MESSAGE =
  "La cancelación del REP de este cobro ya se solicitó ante el SAT y falta que el receptor la acepte: cuando la acepte, vuelve a usar “Cancelar REP” y después cancela el cobro.";

export const COBRO_CANCEL_BLOCKED_BY_UNAVAILABLE_CXC_MESSAGE =
  "No se pudieron consultar las cuentas por cobrar del cobro: no se puede confirmar que se pueda cancelar.";

export const COBRO_CANCEL_BLOCKED_BY_CANCELLED_INVOICE_MESSAGE =
  "Una de las facturas del cobro está cancelada: el cobro no se puede cancelar.";

/**
 * ¿Se ofrece "Cancelar cobro" a ESTE usuario para ESTE cobro? Los permisos del
 * backend (escritura de Finanzas y `CANCELAR-FIN-COBROS`, EC-950) y un estatus
 * cancelable. Que esté BLOQUEADO (REP, factura cancelada) lo dice
 * `getCobroCancelBlockReason`: el botón se muestra deshabilitado.
 */
export const canOfferCobroCancel = (
  cobro: Pick<Cobro, "estatus">,
  user: PermissionContext | null | undefined,
): boolean =>
  hasPermission(FINANCE_WRITE_PERMISSION, user) &&
  hasPermission(FINANCE_CANCEL_PERMISSION.cobros, user) &&
  CANCELLABLE_STATUSES.includes(cobro.estatus);

/**
 * Motivo por el que NO se puede cancelar el cobro, o `null` si se puede. En este
 * orden:
 *
 * 1. Estatus no cancelable (solo `Aplicado` y `Borrador`).
 * 2. `rep_uuid`: el REP quedaría vigente ante el SAT. Si es cancelable
 *    (`isCobroRepCancellable`) el mensaje remite a "Cancelar REP", o, si su
 *    cancelación ya está solicitada, a esperar al receptor y volver a cancelarlo.
 * 3. `rep_pendiente`: un timbrado sin confirmar pudo dejar un REP vigente. Con
 *    id de Facturama (`isCobroRepCancellable`) remite a "Cancelar REP", o, si su
 *    cancelación ya está solicitada, a esperar al receptor y volver a cancelarlo;
 *    sin id, a soporte.
 * 4. Sin datos de CxC (`cxcIndex` en `null`) o una línea cuya CxC no aparece:
 *    no se puede saber si su factura está cancelada, así que se bloquea.
 * 5. Una línea con su CxC `Cancelada` (la factura se canceló).
 *
 * El backend solo rechaza 2 y 3; 4 y 5 son decisión de la UI.
 */
export const getCobroCancelBlockReason = (
  cobro: Pick<
    Cobro,
    "estatus" | "rep_uuid" | "rep_facturama_id" | "rep_pendiente" | "rep_cancelacion_solicitada" | "cobro_detalles"
  >,
  cxcIndex: ReadonlyMap<number, Pick<CuentaPorCobrar, "estatus">> | null,
): string | null => {
  if (!CANCELLABLE_STATUSES.includes(cobro.estatus)) return COBRO_CANCEL_BLOCKED_BY_STATUS_MESSAGE;
  if (cobro.rep_uuid) {
    if (!isCobroRepCancellable(cobro)) return COBRO_CANCEL_BLOCKED_BY_UNCANCELLABLE_REP_MESSAGE;
    return cobro.rep_cancelacion_solicitada
      ? COBRO_CANCEL_BLOCKED_BY_REQUESTED_REP_CANCELLATION_MESSAGE
      : COBRO_CANCEL_BLOCKED_BY_REP_MESSAGE;
  }
  if (cobro.rep_pendiente) {
    if (!isCobroRepCancellable(cobro)) return COBRO_CANCEL_BLOCKED_BY_PENDING_REP_MESSAGE;
    return cobro.rep_cancelacion_solicitada
      ? COBRO_CANCEL_BLOCKED_BY_REQUESTED_REP_CANCELLATION_MESSAGE
      : COBRO_CANCEL_BLOCKED_BY_PENDING_CANCELLABLE_REP_MESSAGE;
  }
  if (!cxcIndex) return COBRO_CANCEL_BLOCKED_BY_UNAVAILABLE_CXC_MESSAGE;
  const cuentas = cobro.cobro_detalles.map((linea) => cxcIndex.get(linea.cxc));
  if (cuentas.some((cuenta) => !cuenta)) return COBRO_CANCEL_BLOCKED_BY_UNAVAILABLE_CXC_MESSAGE;
  if (cuentas.some((cuenta) => cuenta?.estatus === "Cancelada")) {
    return COBRO_CANCEL_BLOCKED_BY_CANCELLED_INVOICE_MESSAGE;
  }
  return null;
};

/**
 * Aviso cuando la petición de cancelar se cortó sin respuesta del backend
 * (`isActionOutcomeUnknown`): pudo aplicarse. Reintentar es seguro: `cancelar/`
 * sobre un cobro ya `Cancelado` responde `400 estatus` sin hacer nada.
 */
export const COBRO_CANCEL_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: la cancelación pudo haberse aplicado. Actualiza los datos y, si el cobro sigue activo, vuelve a intentarlo.";

