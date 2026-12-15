import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import { hasPermission } from "@/src/utils/permissions";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { INVOICE_STATUS } from "../constants/invoiceStatus";
import type { InvoiceEstatus } from "../interfaces/invoice.interface";
import { invoiceCurrencyCode, requiresInvoiceTipoCambio } from "./invoiceCurrency";
import { isInvoiceStamped } from "./invoiceStamping";

/**
 * ¿Se ofrece "Emitir factura"? Solo un `Borrador` ACTIVO: `emitir/` rechaza
 * una eliminada y cualquier otro estatus. `activo` desconocido (`undefined`)
 * cuenta como NO activa: ante la duda no se ofrece una acción irreversible.
 */
export const isInvoiceEmittable = (invoice: {
  activo?: boolean;
  estatus: InvoiceEstatus | string;
}): boolean => invoice.activo === true && invoice.estatus === INVOICE_STATUS.BORRADOR;

/**
 * Qué decir cuando "Emitir" encuentra la factura FRESCA fuera de `Borrador`
 * activo (`isInvoiceEmittable` falso) y no se hace el POST. El caso que
 * importa es el reintento tras un corte sin respuesta: el primer `emitir/` sí
 * pudo aplicarse, así que `Emitida` NO es un "no se emitió" (EC-1106). El
 * texto no dice quién la emitió: esta sesión o alguien más.
 *
 * - `deleted`: `activo === false` (eliminada); nunca se emitió.
 * - `emitted`: ya está `Emitida`; quien llama refresca lo mismo que tras emitir.
 * - `cancelled`: `Cancelada`; ya no puede emitirse.
 * - `other`: cualquier otro caso (`activo` desconocido, estatus no reconocido):
 *   no se afirma si se emitió.
 */
export const describeNotEmittableInvoice = (invoice: {
  id: number;
  folio: string | null;
  activo?: boolean;
  estatus: InvoiceEstatus | string;
}): { kind: "deleted" | "emitted" | "cancelled" | "other"; message: string } => {
  const label = invoice.folio || `#${invoice.id}`;
  if (invoice.activo === false) {
    return { kind: "deleted", message: `La factura ${label} fue eliminada; no se emitió.` };
  }
  if (invoice.estatus === INVOICE_STATUS.EMITIDA) {
    return {
      kind: "emitted",
      message: `La factura ${label} ya está emitida; no hace falta emitirla de nuevo.`,
    };
  }
  if (invoice.estatus === INVOICE_STATUS.CANCELADA) {
    return { kind: "cancelled", message: `La factura ${label} está cancelada; ya no puede emitirse.` };
  }
  return {
    kind: "other",
    message: `La factura ${label} ya no está en Borrador. Revisa su estatus antes de volver a intentarlo.`,
  };
};

/** ¿Se ofrece "Emitir factura" a ESTE usuario para ESTA factura? */
export const canEmitInvoice = (
  invoice: Parameters<typeof isInvoiceEmittable>[0],
  user: PermissionContext | null | undefined,
): boolean => hasPermission(FINANCE_WRITE_PERMISSION, user) && isInvoiceEmittable(invoice);

/**
 * ¿La factura ya tiene CFDI y está fuera de MXN? Entonces su tipo de cambio es
 * el del CFDI y no se toca: el backend aún deja cambiarlo en `Borrador`
 * (nucleo-erp#669), pero la póliza saldría con otro tipo de cambio que el CFDI.
 */
export const isInvoiceTipoCambioLockedByCfdi = (invoice: {
  moneda_nombre: string | null;
  cfdi_uuid: string | null;
}): boolean => isInvoiceStamped(invoice) && requiresInvoiceTipoCambio(invoice);

/** Explicación de "Emitir" bloqueado: timbrada fuera de MXN y sin tipo de cambio. */
export const invoiceStampedWithoutTipoCambioMessage = (moneda: string): string =>
  `La factura ya está timbrada y no tiene tipo de cambio: no puede emitirse, porque cualquier tipo de cambio que se capture para ${moneda || "su moneda"} contradiría su CFDI.`;

/**
 * Motivo por el que "Emitir factura" se muestra bloqueado, o `null`. El
 * backend solo emite una factura con total mayor a 0 (la cuenta por cobrar
 * nace con saldo = total); el mensaje es el suyo. Tampoco se emite una
 * timbrada fuera de MXN sin tipo de cambio: no hay uno que no contradiga su
 * CFDI.
 */
export const getInvoiceEmitBlockReason = (invoice: {
  total: string;
  moneda_nombre: string | null;
  tipo_cambio: string | null;
  cfdi_uuid: string | null;
}): string | null => {
  if (!(Number(invoice.total) > 0)) return "La factura debe tener un total mayor a 0 para emitirse.";
  if (isInvoiceTipoCambioLockedByCfdi(invoice) && invoice.tipo_cambio === null) {
    return invoiceStampedWithoutTipoCambioMessage(invoiceCurrencyCode(invoice));
  }
  return null;
};

/**
 * Mensaje de un fallo de `emitir/` o del PATCH previo que no va bajo el campo
 * del tipo de cambio: el primer mensaje del cuerpo DRF (`estatus`, `total`,
 * la configuración contable de la póliza, el `detail` de un 403/404) o el
 * respaldo genérico (red, 5xx).
 */
export const emitInvoiceErrorMessage = (error: unknown): string =>
  firstDrfFieldMessage(error) ?? extractErrorMessage(error, "No se pudo emitir la factura.");
