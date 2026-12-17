import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import { hasPermission, meetsPermissionRequirement } from "@/src/utils/permissions";
import {
  FINANCE_WRITE_PERMISSION,
  financeSectionReadPermissions,
} from "@/src/constants/financePermissions";

/**
 * ¿Puede el usuario mandar el correo de una factura ("Enviar correo", con o sin
 * "(no fiscal)")? Ver la factura (lectura de Facturación: su subcódigo o
 * `R-CONTABILIDAD`) Y `E-FIN-FACTURAS`, el mismo permiso que "Enviar CFDI"
 * (EC-1106): mandar un documento al cliente es una escritura de Finanzas.
 * Rol "admin" pasa siempre.
 *
 * Lo usan la acción del detalle, la del menú del listado y el Route Handler
 * que renderiza el correo. Es la barrera de la interfaz: el envío real va a
 * `POST /ai/google/gmail/send/` con `documento_tipo: "factura"` y su
 * `documento_id`, y con ellos el backend exige estos mismos códigos (403) y que
 * la factura esté en el alcance del usuario (404) (nucleo-erp#1901/#1915). Sin
 * documento, la redacción libre solo exige sesión.
 */
export const canSendInvoiceEmail = (user: PermissionContext | null | undefined): boolean =>
  meetsPermissionRequirement(financeSectionReadPermissions("invoicing"), user) &&
  hasPermission(FINANCE_WRITE_PERMISSION, user);
