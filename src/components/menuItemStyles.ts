/**
 * Clases de TODO item de menú de Radix Themes (`DropdownMenu.Item`), para que
 * la app tenga un solo resaltado (EC-1079, EC-1083): fondo tenue (`slate-50` /
 * `white/5`) y texto en sky, nunca el sólido de Radix.
 *
 * Por qué con `!`: Radix Themes pinta el item resaltado con una regla SIN capa
 * (`variant="solid"`: fondo `--accent-9`, texto `--accent-contrast`) que gana a
 * las utilidades de Tailwind, que van en capa. Con ese fondo índigo, un hijo
 * con su propio color (un texto gris, un icono verde, un aviso ámbar) quedaba
 * ilegible. El color en reposo también lleva `!`: sin él gana el
 * `color: var(--gray-12)` sin capa de Radix y el item se ve en otro gris hasta
 * que se resalta. No compite con el resaltado: `data-highlighted:` suma un
 * atributo al selector.
 *
 * El proyecto no tiene tailwind-merge: quien use estas clases no debe sumarles
 * otro color de texto, fondo de resaltado ni padding vertical; competirían.
 */

/** Tinte tenue del resaltado para distinguir la acción. */
export type MenuItemTone = "warning" | "danger";

export type MenuItemClassOptions = {
  /**
   * Tinte MUY tenue al resaltar: `"warning"` (ámbar, p. ej. editar) o
   * `"danger"` (rojo, p. ej. cancelar). Sin él, el resaltado de siempre.
   */
  tone?: MenuItemTone;
  /**
   * Acción destructiva (p. ej. cerrar sesión, cancelar un documento): rojo
   * SIEMPRE, no solo al resaltar, con la escala `red` de Radix Themes. Manda
   * sobre `tone` y sobre `selected`.
   */
  destructive?: boolean;
  /**
   * Opción elegida en un menú de selección (el filtro o la vista actual): el
   * texto queda en sky también en reposo, sobre un tinte sky que se refuerza al
   * resaltar (no el slate de los demás). Va además de su indicador (check,
   * negritas): el color solo no basta para distinguirla.
   */
  selected?: boolean;
  /**
   * El item lleva más de una línea (p. ej. una descripción): crece a su
   * contenido. Radix fija `height: var(--base-menu-item-height)` (32px) en
   * `.rt-BaseMenuItem`, una regla sin capa, así que se anula con `!`.
   */
  multiline?: boolean;
  /** Tamaño del texto: `"xs"` (por defecto, menús de tabla) o `"sm"` (menú de usuario). */
  size?: "xs" | "sm";
};

const layoutClass = (size: "xs" | "sm") =>
  `flex items-center gap-2 px-3 py-2 ${size === "sm" ? "text-sm" : "text-xs"} rounded-lg cursor-pointer! outline-none data-disabled:opacity-50 data-disabled:cursor-not-allowed! transition-colors ease-in-out`;

const REST_COLOR_CLASS = "text-slate-600! dark:text-slate-300!";
// Elegida: tinte sky en reposo y uno más fuerte al resaltar, para que siga
// distinguiéndose del resaltado de los demás items (slate). Texto sky-700 en
// claro: sky-600 no llega a 4.5:1 sobre sky-50.
const SELECTED_CLASS =
  "text-sky-700! dark:text-sky-400! bg-sky-50 dark:bg-sky-950/30 data-highlighted:bg-sky-100! dark:data-highlighted:bg-sky-500/15! data-highlighted:text-sky-700! dark:data-highlighted:text-sky-400!";

/**
 * El resaltado de siempre, suelto: para un item que conserva su propio layout
 * (tipografía, padding) y solo necesita no caer en el sólido de Radix.
 */
export const MENU_ITEM_HIGHLIGHT_CLASS =
  "data-highlighted:bg-slate-50! dark:data-highlighted:bg-white/5! data-highlighted:text-sky-700! dark:data-highlighted:text-sky-400!";

// Destructiva: rojo en reposo y un fondo rojo tenue al resaltar, con los tokens
// de la escala `red` de Radix Themes (claro y oscuro salen de la escala).
const DESTRUCTIVE_CLASS =
  "text-(--red-11)! data-highlighted:bg-(--red-a3)! data-highlighted:text-(--red-12)!";

const TONE_HIGHLIGHT_CLASS: Record<MenuItemTone, string> = {
  warning:
    "data-highlighted:bg-amber-50! dark:data-highlighted:bg-amber-500/10! data-highlighted:text-amber-700! dark:data-highlighted:text-amber-300!",
  danger:
    "data-highlighted:bg-rose-50! dark:data-highlighted:bg-rose-500/10! data-highlighted:text-rose-700! dark:data-highlighted:text-rose-300!",
};

/**
 * Clases completas de un item de menú. Con `tone`, el resaltado es el del tono
 * y no el de siempre, para que dos `!` no compitan por la misma propiedad (los
 * resolvería el orden del CSS, no la intención); `destructive` usa los suyos.
 */
export const menuItemClassName = ({
  tone,
  destructive = false,
  selected = false,
  multiline = false,
  size = "xs",
}: MenuItemClassOptions = {}): string => {
  const color = destructive ? DESTRUCTIVE_CLASS : selected ? SELECTED_CLASS : REST_COLOR_CLASS;
  const highlight =
    destructive || selected ? "" : tone ? TONE_HIGHLIGHT_CLASS[tone] : MENU_ITEM_HIGHLIGHT_CLASS;
  return [layoutClass(size), color, multiline ? "h-auto! min-h-8 py-1.5!" : "", highlight]
    .filter(Boolean)
    .join(" ");
};
