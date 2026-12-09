"use client";

import { Fragment, type ComponentType, type ReactNode, type SVGProps } from "react";
import { DropdownMenu } from "@radix-ui/themes";
import { useSession } from "next-auth/react";
import { DotsVerticalIcon } from "./Icons";
import { getVisibleActionItems } from "@/src/utils/actionMenuVisibility";
import Link from "next/link";

const ITEM_LAYOUT_CLASS =
  "flex items-center gap-2 px-3 py-2 text-xs rounded-lg cursor-pointer! outline-none data-disabled:opacity-50 data-disabled:cursor-not-allowed transition-colors ease-in-out";
// El resaltado lleva `!`, como `TONE_CLASS`: la regla sin capa de Radix Themes
// para el item resaltado (`variant="solid"`: fondo `--accent-9`, texto blanco)
// gana a las utilidades de Tailwind, que van en capa. Va aparte del resto para
// no competir con `TONE_CLASS` (dos `!` sobre la misma propiedad los resolvería
// el orden del CSS, no la intención): con `tone`, solo va el del tono.
const ITEM_CLASS = `${ITEM_LAYOUT_CLASS} text-slate-600 dark:text-slate-300`;
const ITEM_HIGHLIGHT_CLASS =
  " data-highlighted:bg-slate-50! dark:data-highlighted:bg-white/5! data-highlighted:text-sky-600! dark:data-highlighted:text-sky-400!";
// Destructiva: rojo en reposo y un fondo rojo tenue al resaltar, con los tokens
// de la escala `red` de Radix Themes (claro y oscuro salen de la escala).
const DESTRUCTIVE_ITEM_CLASS = `${ITEM_LAYOUT_CLASS} text-(--red-11)! data-highlighted:bg-(--red-a3)! data-highlighted:text-(--red-12)!`;

export type ActionMenuItem = {
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  onSelect?: () => void;
  disabled?: boolean;
  permission?: string;
  visible?: boolean;
  /** Evita que Radix cierre el menú al seleccionar — usar en acciones async cuyo label refleja un estado pendiente. */
  keepOpenOnSelect?: boolean;
  /**
   * Opcional: el item ES un enlace (`<Link>` de Next vía `asChild`), así que
   * clic medio y Ctrl+clic abren una pestaña nueva. Sin él, el item es el de
   * siempre (`onSelect`).
   */
  href?: string;
  /**
   * Opcional: texto secundario bajo la etiqueta, p. ej. el motivo de un item
   * deshabilitado. Sin él, el item se pinta exactamente como antes.
   */
  description?: string;
  /**
   * Opcional: `title` nativo del item (el tooltip del navegador), p. ej. qué
   * abre un enlace. Para el motivo de un item deshabilitado, `description`.
   */
  title?: string;
  /**
   * Opcional: tinte MUY tenue al pasar el cursor para distinguir la acción —
   * `"warning"` (ámbar, p. ej. editar) o `"danger"` (rojo, p. ej. cancelar).
   * Sin él, el resaltado de siempre.
   */
  tone?: "warning" | "danger";
  /**
   * Opcional: acción destructiva (p. ej. cancelar un documento). A diferencia
   * de `tone: "danger"`, el item va en rojo SIEMPRE, no solo al pasar el
   * cursor, con la escala `red` de Radix Themes (`color="red"` y sus tokens).
   * Manda sobre `tone`.
   */
  destructive?: boolean;
  /**
   * Opcional: separador antes del item, p. ej. para apartar una acción
   * destructiva de las demás. Solo se pinta si hay un item VISIBLE antes de
   * este: nunca queda una raya al inicio del menú.
   */
  separatorBefore?: boolean;
};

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
 */
const itemClassName = ({ description, tone, destructive }: ActionMenuItem) => {
  const base = destructive ? DESTRUCTIVE_ITEM_CLASS : ITEM_CLASS;
  const highlight = destructive ? "" : tone ? TONE_CLASS[tone] : ITEM_HIGHLIGHT_CLASS;
  return (description ? `${base} h-auto! min-h-8 py-1.5!` : base) + highlight;
};

/** Etiqueta del item y, si la trae, su descripción debajo. */
const ItemText = ({ label, description }: { label: string; description?: string }) =>
  description ? (
    <span className="flex flex-col gap-0.5 min-w-0">
      <span>{label}</span>
      <span className="max-w-64 whitespace-normal text-[11px] leading-snug text-slate-400 dark:text-slate-500">
        {description}
      </span>
    </span>
  ) : (
    <span>{label}</span>
  );

interface ActionMenuProps {
  items: ActionMenuItem[];
  ariaLabel?: string;
  align?: "start" | "center" | "end";
  /**
   * Disparador personalizado que reemplaza el botón "⋮" por defecto — p. ej.
   * el folio/id de la fila, cuando ese dato ya funciona como la acción
   * principal ("ver detalle") y el resto del menú cuelga de él. Debe ser un
   * único elemento (Radix `DropdownMenu.Trigger` le reenvía sus props, igual
   * que al botón por defecto). Por defecto (`undefined`) conserva el botón
   * de puntos verticales de siempre.
   */
  trigger?: ReactNode;
  /**
   * Qué pintar cuando ningún item queda visible (`getVisibleActionItems`):
   * p. ej. el nombre de la fila como texto plano, para que un usuario de solo
   * lectura no lo pierda junto con el menú. Por defecto, nada.
   */
  renderWhenEmpty?: ReactNode;
}

export const ActionMenu = ({
  items,
  ariaLabel = "Abrir menú de acciones",
  align = "end",
  trigger,
  renderWhenEmpty = null,
}: ActionMenuProps) => {
  const { data: session } = useSession();
  const visibleItems = getVisibleActionItems(items, session?.user);

  if (visibleItems.length === 0) {
    return renderWhenEmpty;
  }

  return (
    // `modal={false}` a propósito: los items suelen abrir un `MainDialog` en el
    // MISMO tick en que el menú se cierra. Con el menú modal, su
    // DismissableLayer y la del diálogo se traslapan sobre el mismo
    // `originalBodyPointerEvents` compartido y, al cerrar el diálogo con Escape,
    // el `body` se quedaba en `pointer-events: none` (página muerta al mouse).
    // Bug conocido de Radix: radix-ui/primitives#3317. No modal, el menú no toca
    // ese bloqueo y solo el diálogo lo gestiona.
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger>
        {trigger ?? (
          <button
            type="button"
            aria-label={ariaLabel}
            className="p-1.5 rounded-lg cursor-pointer text-slate-400 hover:text-sky-600 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
          >
            <DotsVerticalIcon className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content
        align={align}
        className="bg-white! dark:bg-zinc-900! min-w-48 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 z-50 p-1"
      >
        {visibleItems.map((item, index) => {
          const Icon = item.icon;
          // `color="red"`: la escala de Radix del item destructivo (sus tokens
          // `--red-*` los fija la clase). Sin `destructive`, sin `color`, como antes.
          const color = item.destructive ? ("red" as const) : undefined;
          const separator =
            item.separatorBefore && index > 0 ? (
              <DropdownMenu.Separator className="my-1!" />
            ) : null;
          if (item.href) {
            return (
              <Fragment key={index}>
                {separator}
                <DropdownMenu.Item
                  asChild
                  color={color}
                  onSelect={() => item.onSelect?.()}
                  disabled={item.disabled}
                  className={itemClassName(item)}
                >
                  <Link href={item.href} title={item.title}>
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <ItemText label={item.label} description={item.description} />
                  </Link>
                </DropdownMenu.Item>
              </Fragment>
            );
          }
          return (
            <Fragment key={index}>
              {separator}
              <DropdownMenu.Item
                color={color}
                onSelect={(event) => {
                  if (item.keepOpenOnSelect) event.preventDefault();
                  item.onSelect?.();
                }}
                disabled={item.disabled}
                title={item.title}
                className={itemClassName(item)}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <ItemText label={item.label} description={item.description} />
              </DropdownMenu.Item>
            </Fragment>
          );
        })}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
};
