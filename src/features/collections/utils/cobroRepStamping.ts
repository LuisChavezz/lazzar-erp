import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import { hasPermission } from "@/src/utils/permissions";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { drfFieldMessage, firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import type { Cobro } from "../interfaces/collection.interface";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";

type CobroRepState = Pick<Cobro, "estatus" | "activo" | "rep_uuid" | "rep_pendiente" | "facturas_ppd">;

/**
 * ¿Se ofrece "Timbrar REP" para este cobro? Solo un cobro `Aplicado`, ACTIVO,
 * sin REP, sin un timbrado pendiente de confirmación y con TODAS sus facturas
 * PPD (`facturas_ppd`, EC-1107/EC-1108): una factura PUE no lleva complemento
 * de pago. Sin `facturas_ppd` (una respuesta de escritura, que no lo trae) no
 * se ofrece.
 *
 * Las demás reglas POR FACTURA (timbrada, mismo receptor) no se evalúan aquí:
 * el cobro no trae esos datos y el backend responde 400 con el motivo en `rep`,
 * que se muestra tal cual. Ese 400 sigue siendo el respaldo del PPD.
 */
export const isCobroRepStampable = (cobro: CobroRepState): boolean =>
  cobro.estatus === "Aplicado" &&
  cobro.activo === true &&
  !cobro.rep_uuid &&
  !cobro.rep_pendiente &&
  cobro.facturas_ppd === true;

/** ¿Se ofrece "Timbrar REP" a ESTE usuario para ESTE cobro? */
export const canStampCobroRep = (
  cobro: CobroRepState,
  user: PermissionContext | null | undefined,
): boolean => hasPermission(FINANCE_WRITE_PERMISSION, user) && isCobroRepStampable(cobro);

/**
 * ¿Hay un timbrado del REP SIN CONFIRMAR? El backend marca `rep_pendiente`
 * cuando Facturama no confirmó (timeout, red, 5xx o respuesta sin UUID): el REP
 * pudo generarse ante el SAT aunque el cobro no tenga `rep_uuid`. Mientras siga
 * marcado, `timbrar-rep/` lo rechaza. Con `rep_facturama_id` se puede cancelar
 * con "Cancelar REP" (EC-1126); sin él, solo soporte puede resolverlo.
 */
export const isCobroRepPending = (cobro: Pick<Cobro, "rep_uuid" | "rep_pendiente">): boolean =>
  cobro.rep_pendiente === true && !cobro.rep_uuid;

/**
 * Nota en lugar del botón mientras el timbrado del REP está pendiente de
 * confirmación y no hay id de Facturama: `cancelar-rep/` no lo acepta.
 */
export const COBRO_REP_PENDING_MESSAGE =
  "El timbrado del REP está pendiente de confirmación con Facturama. Soporte debe revisarlo antes de volver a timbrar.";

/**
 * La misma nota cuando el timbrado pendiente SÍ tiene id de Facturama
 * (EC-1126): se puede cancelar desde la pantalla con "Cancelar REP".
 */
export const COBRO_REP_PENDING_CANCELLABLE_MESSAGE =
  "El timbrado del REP está pendiente de confirmación con Facturama y no se puede volver a timbrar. Si no debe quedar vigente, cancélalo ante el SAT con “Cancelar REP”.";

/** La nota del timbrado pendiente que corresponde a este cobro. */
export const getCobroRepPendingMessage = (cobro: Pick<Cobro, "rep_facturama_id">): string =>
  cobro.rep_facturama_id ? COBRO_REP_PENDING_CANCELLABLE_MESSAGE : COBRO_REP_PENDING_MESSAGE;

/**
 * Aviso cuando la petición de timbrado se cortó sin respuesta del backend: el
 * servidor pudo llegar a timbrar ante el SAT sin alcanzar a guardarlo.
 */
export const COBRO_REP_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: el REP pudo haberse timbrado ante el SAT. No vuelvas a intentarlo; consulta con soporte antes de timbrar de nuevo.";

/**
 * Mensaje de un fallo de `timbrar-rep/`. Todo error de negocio llega bajo `rep`
 * (string o lista) y se muestra tal cual, sin interpretarlo; un 403 trae
 * `detail` (lo cubre `firstDrfFieldMessage`). Un corte sin respuesta avisa que
 * el REP pudo timbrarse; el resto (404, 500) cae en el extractor genérico.
 */
export const stampCobroRepErrorMessage = (error: unknown): string =>
  drfFieldMessage(error, "rep") ??
  (isActionOutcomeUnknown(error) ? COBRO_REP_UNCONFIRMED_MESSAGE : undefined) ??
  firstDrfFieldMessage(error) ??
  extractErrorMessage(error, "No se pudo timbrar el REP.");
