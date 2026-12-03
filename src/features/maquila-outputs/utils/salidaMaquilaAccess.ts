import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import { canSeeProductionCosts, hasProductionPermission } from "@/src/utils/productionPermissions";
import { hasAnyPermission } from "@/src/utils/permissions";
import { canAccessRoute } from "@/src/utils/routeAccess";
import type { SalidaMaquilaOrigen } from "../interfaces/salida-maquila.interface";

/**
 * nucleo-erp#1603: las SM de O.B. y O.R. son del espacio de almacén de
 * bordados y se gobiernan con el permiso de O.B. (que cubre O.R.); las de O.P.
 * siguen con los de O.P. Quien tiene O.P. conserva el acceso a todas.
 */
const esServicio = (origen: SalidaMaquilaOrigen) => origen === "OB" || origen === "OR";

/** Ruta del listado de SM: su regla de acceso (`R-PRODUCCION-OP`) es la de leer SM. */
export const SALIDAS_MAQUILA_PATH = "/manufacturing/maquila-outputs";

/**
 * Ver SM fuera de su pantalla (la sección de la OB y la OR): la misma regla que
 * la ruta del listado, así que no puede discrepar del menú ni del proxy.
 */
export const canReadSalidaMaquila = (
  user: PermissionContext | null | undefined,
  origen: SalidaMaquilaOrigen = "OP",
): boolean =>
  canAccessRoute(SALIDAS_MAQUILA_PATH, user) ||
  (esServicio(origen) && hasAnyPermission(["R-PRODUCCION-OB"], user));

/**
 * Cancelar una SM: `C-PRODUCCION-OP`, el mismo código con el que se genera
 * (sin cambio en EC-868).
 */
export const canWriteSalidaMaquila = (
  user: PermissionContext | null | undefined,
  origen: SalidaMaquilaOrigen = "OP",
): boolean =>
  hasProductionPermission(user, "OP", "C") ||
  (esServicio(origen) && hasProductionPermission(user, "OB", "C"));

/**
 * "Generar SM" exige además `R-PRODUCCION-COSTOS` (EC-868): el alta captura el
 * precio de maquila por renglón y muestra su importe y total, así que quien no
 * ve costos no la ofrece.
 */
export const canGenerateSalidaMaquila = (
  user: PermissionContext | null | undefined,
  origen: SalidaMaquilaOrigen = "OP",
): boolean => canWriteSalidaMaquila(user, origen) && canSeeProductionCosts(user);
