"use client";

import type { ReactNode } from "react";
import { ActionMenu, type ActionMenuItem } from "./ActionMenu";
import { ACTIONABLE_TEXT_CLASS } from "./folioStyles";
import { ChevronRightIcon, ViewIcon } from "./Icons";

interface FolioModeProps {
  folio: string;
  /**
   * Nombre del menú para lectores de pantalla cuando el folio puede venir
   * vacío (p. ej. el id del registro). Sin él, el folio.
   */
  menuLabel?: string;
  items: ActionMenuItem[];
  /** Badge de estatus que va junto al folio. */
  status?: ReactNode;
}

interface NameModeProps {
  /** Nombre del registro (empleado, contrato…) que dispara el menú. */
  name: string;
  /**
   * "Ver detalle", siempre la PRIMERA acción del menú: con `href` es un enlace
   * real (clic medio abre otra pestaña); `onSelect` corre además del enlace
   * (p. ej. sembrar la caché del detalle). Sin él, el menú lleva solo `items`.
   */
  detail?: Pick<ActionMenuItem, "href" | "onSelect">;
  items: ActionMenuItem[];
  /**
   * Punto de `activo` junto al nombre, con su tooltip. `undefined` = el
   * registro no tiene ese ciclo de vida y no se pinta.
   */
  active?: boolean;
  /**
   * Texto secundario bajo el nombre que NO es un estatus (p. ej. el número de
   * empleado): va antes de `status` si hay ambos.
   */
  subtitle?: ReactNode;
  /** Badge de estatus de negocio (`estado`) bajo el nombre. */
  status?: ReactNode;
  /**
   * El nombre no es propio del registro sino DERIVADO (p. ej. una oportunidad
   * sin título que se nombra por su cliente): se pinta en cursiva (y atenuado
   * cuando queda como texto plano) y el tooltip agrega esta aclaración ("Sin
   * título"). Sin él, el nombre se pinta como siempre.
   */
  derivedNameHint?: string;
}

const FOLIO_TYPOGRAPHY = "font-mono text-[13px] font-bold whitespace-nowrap";

/**
 * Celda que ES el menú de acciones de la fila: el folio o el nombre (con ">"
 * para que se lea como algo que se puede abrir) dispara el `ActionMenu`, y debajo
 * va el estatus. Reemplaza el par de columnas aparte "Estatus" y
 * "Acciones" — mismo patrón que el folio de Órdenes de compra y de
 * Cotizaciones de Mesa de Control.
 *
 * El disparador es texto accionable (EC-1071): siempre en azul
 * (`ACTIONABLE_TEXT_CLASS`). Sin ninguna acción visible para el usuario no hay
 * menú que abrir: el folio o el nombre queda como texto plano.
 *
 * Dos modos:
 * - `folio`: listados con folio (Producción, Finanzas).
 * - `name`: listados sin folio (catálogos, RH), al estilo de Clientes: el nombre
 *   dispara el menú, con "Ver detalle" como primera acción, el punto de
 *   `activo` a su lado y el badge de `estado` debajo. Un listado con los dos
 *   ciclos (contratos, incidencias) pasa `active` y `status`.
 *
 * Las acciones (y los diálogos que abran) los decide la tabla: aquí solo se
 * pintan. El `ariaLabel` nombra el menú; el botón lleva su propio nombre
 * accesible con el folio o el nombre.
 */
export function FolioActionMenu(props: FolioModeProps | NameModeProps) {
  if ("name" in props) {
    return <NameActionMenu {...props} />;
  }
  const { folio, menuLabel, items, status } = props;
  return (
    // Folio arriba y estatus debajo: siempre en dos líneas, para que el folio
    // (largo, tipo `2026-CM-00006`) nunca empuje ni recorte la etiqueta.
    <div className="flex flex-col items-start gap-1 min-w-0">
      <RowMenuTrigger
        label={menuLabel || folio}
        items={items}
        className={`group inline-flex items-center gap-1 ${FOLIO_TYPOGRAPHY} ${ACTIONABLE_TEXT_CLASS}`}
        // Sin acciones visibles (p. ej. un usuario de solo lectura) el folio
        // sigue a la vista, como texto plano.
        renderWhenEmpty={
          <span className={`${FOLIO_TYPOGRAPHY} text-slate-800 dark:text-white`}>{folio || "—"}</span>
        }
      >
        {folio || "—"}
      </RowMenuTrigger>
      {status}
    </div>
  );
}

function NameActionMenu({
  name,
  detail,
  items,
  active,
  subtitle,
  status,
  derivedNameHint,
}: NameModeProps) {
  const menuItems: ActionMenuItem[] = detail
    ? [{ label: "Ver detalle", icon: ViewIcon, ...detail }, ...items]
    : items;
  const activeLabel = active ? "Activo" : "Inactivo";
  const nameTitle = name ? (derivedNameHint ? `${name} (${derivedNameHint})` : name) : undefined;
  const derivedCls = derivedNameHint ? " italic" : "";
  return (
    <div className="flex flex-col items-start gap-1 min-w-0">
      <div className="flex items-center gap-2 min-w-0 max-w-full">
        {active !== undefined && (
          <span
            className={`h-2.5 w-2.5 rounded-full shrink-0 ${active ? "bg-emerald-500" : "bg-slate-400"}`}
            role="img"
            aria-label={activeLabel}
            title={activeLabel}
          />
        )}
        <RowMenuTrigger
          label={name}
          items={menuItems}
          className={`group inline-flex items-center gap-1 min-w-0 font-medium text-left ${ACTIONABLE_TEXT_CLASS}`}
          chevronExtraClassName=" shrink-0"
          // Sin ninguna acción visible (un catálogo sin "Ver detalle" ante un
          // usuario de solo lectura) el menú no se pinta: el nombre queda
          // como texto plano en vez de desaparecer.
          renderWhenEmpty={
            <span
              className={`truncate font-medium${derivedNameHint ? " italic text-slate-400 dark:text-slate-500" : " text-slate-700 dark:text-slate-200"}`}
              title={nameTitle}
            >
              {name || "—"}
            </span>
          }
        >
          {/* `title` con el nombre completo: truncado, solo así se puede leer. Al
              pasar el cursor sobre el texto gana el del span sobre el
              "Ver acciones" del botón; el menú se abre igual. */}
          <span className={`truncate${derivedCls}`} title={nameTitle}>
            {name || "—"}
          </span>
        </RowMenuTrigger>
      </div>
      {subtitle}
      {status}
    </div>
  );
}

/**
 * El disparador común de los dos modos: el `ActionMenu` con el texto de la
 * fila y el ">" que lo marca como algo que se abre. Cada modo pone su
 * tipografía (`className`) y su contenido; el nombre accesible, el tooltip y
 * el chevron son los mismos.
 */
function RowMenuTrigger({
  label,
  items,
  className,
  chevronExtraClassName = "",
  renderWhenEmpty,
  children,
}: {
  /** Folio o nombre: nombra el menú y el botón para lectores de pantalla. */
  label: string;
  items: ActionMenuItem[];
  className: string;
  chevronExtraClassName?: string;
  /** Ver `ActionMenu.renderWhenEmpty`: el texto plano sin acciones. */
  renderWhenEmpty: ReactNode;
  children: ReactNode;
}) {
  return (
    <ActionMenu
      items={items}
      renderWhenEmpty={renderWhenEmpty}
      ariaLabel={`Acciones de ${label}`}
      align="start"
      trigger={
        <button
          type="button"
          aria-label={`Ver acciones de ${label}`}
          title="Ver acciones"
          className={className}
        >
          {children}
          <ChevronRightIcon
            className={`w-3.5 h-3.5 text-slate-400 dark:text-slate-500 group-hover:text-sky-500 dark:group-hover:text-sky-400 group-hover:translate-x-0.5 transition-all${chevronExtraClassName}`}
            aria-hidden="true"
          />
        </button>
      }
    />
  );
}
