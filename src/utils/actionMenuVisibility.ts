import type { ActionMenuItem } from "@/src/components/ActionMenu";
import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import { hasPermission } from "./permissions";
import { menuItemClassName } from "@/src/components/menuItemStyles";

/**
 * Items de un `ActionMenu` que el usuario ve: los que no se ocultaron con
 * `visible: false` y cuyo `permission`, si lo traen, tiene. Es la ÚNICA regla
 * de visibilidad del menú: `ActionMenu` la usa para decidir si se pinta o cae
 * a su `renderWhenEmpty`.
 */
export const getVisibleActionItems = (
  items: readonly ActionMenuItem[],
  user?: PermissionContext | null,
): ActionMenuItem[] =>
  items.filter(
    (item) => (item.visible ?? true) && (!item.permission || hasPermission(item.permission, user)),
  );

/**
 * Clases del item: las de todo item de menú (`menuItemClassName`, EC-1083), con
 * su `tone` o `destructive`. Con `description` el item crece a su contenido
 * (`multiline`). Sin descripción queda exactamente como antes.
 */
export const actionMenuItemClassName = ({ description, tone, destructive }: ActionMenuItem) =>
  menuItemClassName({ tone, destructive, multiline: Boolean(description) });

/**
 * ¿Va un separador antes del item `index` de los items YA visibles
 * (`getVisibleActionItems`)? Solo si lo pide (`separatorBefore`) y hay otro
 * item visible antes: nunca queda una raya al inicio del menú.
 */
export const hasSeparatorBefore = (
  visibleItems: readonly ActionMenuItem[],
  index: number,
): boolean => Boolean(visibleItems[index]?.separatorBefore) && index > 0;
