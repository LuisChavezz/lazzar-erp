"use client";

import { useId } from "react";
import { ChevronDownIcon, XIcon } from "./Icons";
import { InactiveRecordBadge } from "./InactiveRecordBadge";

/**
 * Props de un filtro por entidad con selector en el servidor (cliente,
 * vendedor…) que se monta en `DocumentListFilters` (`picker`). El id aplicado
 * sale de la URL; el componente resuelve su etiqueta y abre su selector.
 */
export interface EntityFilterPickerProps {
  /** Id aplicado; `undefined` = sin filtro ("Todos"). */
  value: number | undefined;
  onChange: (id: number | undefined) => void;
}

interface EntityPickerFilterFieldProps {
  label: string;
  /** Texto sin filtro ("Todos los clientes"). */
  allLabel: string;
  /**
   * Etiqueta del valor aplicado (resuelta con `?ids=`, o su texto de respaldo
   * si no se pudo); `undefined` = sin filtro.
   */
  appliedLabel: string | undefined;
  /** El registro aplicado está dado de baja: se marca "Inactivo". */
  appliedInactive?: boolean;
  /** El valor aplicado aún se resuelve: el campo dice "Cargando…" y no abre. */
  isResolving?: boolean;
  /** Error al resolver el valor aplicado, bajo el campo (que sigue activo). */
  error?: string;
  /** Abre el selector. */
  onOpen: () => void;
  /** Quita el filtro (vuelve a "Todos"). */
  onClear: () => void;
}

/**
 * Campo de filtro que abre un selector con búsqueda en el servidor, en vez de
 * un `<select>` con el catálogo completo (EC-1140). Pinta la etiqueta del valor
 * aplicado (o "Todos…") con el aspecto de `FormSelect`; con un valor aplicado
 * ofrece "Quitar filtro" en lugar de la flecha. El selector no confirma en
 * vacío: volver a "Todos" es quitar el filtro desde aquí.
 *
 * Solo presentación: quien lo usa resuelve la etiqueta (`?ids=`) y monta el
 * diálogo (ver `CustomerFilterPicker`, `SellerFilterPicker`).
 */
export function EntityPickerFilterField({
  label,
  allLabel,
  appliedLabel,
  appliedInactive = false,
  isResolving = false,
  error,
  onOpen,
  onClear,
}: EntityPickerFilterFieldProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const errorId = `${id}-error`;
  const isApplied = appliedLabel !== undefined;
  const text = isResolving ? "Cargando…" : (appliedLabel ?? allLabel);

  return (
    <div className="group/field w-full">
      <span
        id={labelId}
        className="text-[11px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block transition-colors group-focus-within/field:text-brand-500"
      >
        {label}
      </span>
      <div className="relative">
        <button
          type="button"
          aria-labelledby={`${labelId} ${valueId}`}
          aria-describedby={error ? errorId : undefined}
          aria-haspopup="dialog"
          aria-busy={isResolving || undefined}
          disabled={isResolving}
          onClick={onOpen}
          className="w-full flex items-center gap-2 bg-slate-50 dark:bg-black/20 border border-slate-300 dark:border-slate-700 rounded-xl px-4 py-3 pr-10 text-left text-sm font-medium outline-none transition-all cursor-pointer hover:bg-white dark:hover:bg-black/40 focus-visible:ring-2 focus-visible:ring-brand-500/20 focus-visible:border-brand-500 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <span
            id={valueId}
            title={isApplied && !isResolving ? appliedLabel : undefined}
            className={`truncate ${
              isApplied && !isResolving
                ? "text-slate-900 dark:text-white"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            {text}
          </span>
          {isApplied && !isResolving && appliedInactive && <InactiveRecordBadge />}
        </button>
        {isApplied ? (
          <button
            type="button"
            onClick={onClear}
            aria-label={`Quitar filtro de ${label.toLowerCase()}`}
            title="Quitar filtro"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
          >
            <XIcon className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500 dark:text-slate-400">
            <ChevronDownIcon className="w-4 h-4" aria-hidden="true" />
          </div>
        )}
      </div>
      {error && (
        <p
          id={errorId}
          role="alert"
          className="ml-1 mt-1 text-xs font-medium text-red-600 dark:text-red-400"
        >
          {error}
        </p>
      )}
    </div>
  );
}
