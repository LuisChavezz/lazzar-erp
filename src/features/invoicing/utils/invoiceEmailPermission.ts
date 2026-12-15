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
 * que renderiza el correo. No es una frontera de seguridad: el envío real va a
 * `POST /ai/google/gmail/send/`, que en el backend solo exige sesión.
 */
export const canSendInvoiceEmail = (user: PermissionContext | null | undefined): boolean =>
  meetsPermissionRequirement(financeSectionReadPermissions("invoicing"), user) &&
  hasPermission(FINANCE_WRITE_PERMISSION, user);
