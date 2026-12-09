import type { ActionMenuItem } from "@/src/components/ActionMenu";
import type { PermissionContext } from "@/src/interfaces/permission-context.interface";
import { hasPermission } from "./permissions";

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

const ITEM_LAYOUT_CLASS =
  "flex items-center gap-2 px-3 py-2 text-xs rounded-lg cursor-pointer! outline-none data-disabled:opacity-50 data-disabled:cursor-not-allowed transition-colors ease-in-out";
// El resaltado lleva `!`, como `TONE_CLASS`: la regla sin capa de Radix Themes
// para el item resaltado (`variant="solid"`: fondo `--accent-9`, texto blanco)
// gana a las utilidades de Tailwind, que van en capa. Va aparte del resto para
// no competir con `TONE_CLASS` (dos `!` sobre la misma propiedad los resolvería
// el orden del CSS, no la intención): con `tone`, solo va el del tono.
// El color en reposo también lleva `!`: sin él gana el `color: var(--gray-12)`
// sin capa de Radix y el item se ve en otro gris hasta que se resalta. No
// compite con el resaltado: `data-highlighted:` suma un atributo al selector.
const ITEM_CLASS = `${ITEM_LAYOUT_CLASS} text-slate-600! dark:text-slate-300!`;
const ITEM_HIGHLIGHT_CLASS =
  " data-highlighted:bg-slate-50! dark:data-highlighted:bg-white/5! data-highlighted:text-sky-600! dark:data-highlighted:text-sky-400!";
// Destructiva: rojo en reposo y un fondo rojo tenue al resaltar, con los tokens
// de la escala `red` de Radix Themes (claro y oscuro salen de la escala).
const DESTRUCTIVE_ITEM_CLASS = `${ITEM_LAYOUT_CLASS} text-(--red-11)! data-highlighted:bg-(--red-a3)! data-highlighted:text-(--red-12)!`;

const TONE_CLASS: Record<NonNullable<ActionMenuItem["tone"]>, string> = {
  warning:
    " data-highlighted:bg-amber-50! dark:data-highlighted:bg-amber-500/10! data-highlighted:text-amber-700! dark:data-highlighted:text-amber-300!",
  danger:
    " data-highlighted:bg-rose-50! dark:data-highlighted:bg-rose-500/10! data-highlighted:text-rose-700! dark:data-highlighted:text-rose-300!",
};

/**
 * Clases del item. Con `description` el item crece a su contenido: Radix Themes
 * fija `height: var(--base-menu-item-height)` (32px) en `.rt-BaseMenuItem`, una
 * regla sin capa que gana a las utilidades de Tailwind, así que se anula con
 * `!`. Sin descripción queda exactamente como antes.
 *
 * Un item `destructive` usa su propia clase (rojo en reposo y al resaltar) y
 * manda sobre `tone`; con `tone`, el resaltado es el del tono y no el de
 * siempre, para que dos `!` no compitan por la misma propiedad.
 */
export const actionMenuItemClassName = ({ description, tone, destructive }: ActionMenuItem) => {
  const base = destructive ? DESTRUCTIVE_ITEM_CLASS : ITEM_CLASS;
  const highlight = destructive ? "" : tone ? TONE_CLASS[tone] : ITEM_HIGHLIGHT_CLASS;
  return (description ? `${base} h-auto! min-h-8 py-1.5!` : base) + highlight;
};

/**
 * ¿Va un separador antes del item `index` de los items YA visibles
 * (`getVisibleActionItems`)? Solo si lo pide (`separatorBefore`) y hay otro
 * item visible antes: nunca queda una raya al inicio del menú.
 */
export const hasSeparatorBefore = (
  visibleItems: readonly ActionMenuItem[],
  index: number,
): boolean => Boolean(visibleItems[index]?.separatorBefore) && index > 0;
