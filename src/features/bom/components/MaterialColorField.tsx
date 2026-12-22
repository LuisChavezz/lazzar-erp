"use client";

import { FormSelect } from "@/src/components/FormSelect";
import { PlusIcon } from "@/src/components/Icons";
import type { FormFieldError } from "@/src/utils/getFieldError";
import type { MaterialColorOption, MaterialColorsState } from "../hooks/useMaterialColors";
import { useVariantStock } from "../hooks/useVariantStock";
import {
  colorMixWarning,
  COLOR_PENDING,
  countMaterialRows,
  isLastMaterialRow,
  takenColors,
  type MaterialColorRow,
  type SavedMaterialRow,
} from "../utils/materialColorRows";

/** Valor del `<option>` "Sin color" (`null` no cabe en un `<select>`). */
const WITHOUT_COLOR = "none";

const HINT_CLASS = "text-xs text-slate-500 dark:text-slate-400";
const WARNING_CLASS = "text-xs font-medium text-amber-700 dark:text-amber-400";
const OPTION_CLASS = "bg-white dark:bg-zinc-900 text-slate-900 dark:text-white";
const LINK_BUTTON_CLASS =
  "inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:no-underline";

export const OUT_OF_STOCK_WARNING =
  "Sin existencia de este color en los almacenes que puedes ver; la pre-orden lo pedirá por compra.";
export const NO_ACTIVE_COLORS_HINT = "Este material no tiene colores activos en el catálogo.";
export const ALL_COLORS_USED_HINT = "Ya están todos los colores activos de este material.";
export const PENDING_COLOR_HINT = "Elige el color del renglón anterior para agregar otro.";

interface MaterialColorFieldProps {
  /** Nombre del campo en el formulario (`materia_prima_detalle[0].componente_variante`). */
  name: string;
  /** Nombre del material, sin color: para los avisos y las etiquetas accesibles. */
  materialName: string;
  /** Todos los renglones del formulario y la posición de este. */
  rows: readonly MaterialColorRow[];
  index: number;
  colors: MaterialColorsState;
  /** Renglones de la BOM ya guardada con la que se fusionará el alta. */
  savedRows?: readonly SavedMaterialRow[];
  /**
   * Edición de una BOM: el color con que el renglón está guardado. Se puede
   * conservar o volver a elegir aunque su variante ya no esté activa, y no se
   * revisa su existencia: el aviso es para un color recién elegido.
   */
  currentColor?: MaterialColorOption;
  /** `false`: no avisar de la mezcla con y sin color (nada cambió en el material). */
  warnColorMix?: boolean;
  error?: FormFieldError;
  disabled?: boolean;
  onChange: (variantId: number | null) => void;
  /** Sin ellos no se ofrece agregar ni quitar renglones (edición de una BOM). */
  onAddColor?: () => void;
  onRemove?: () => void;
  onRetryColors: () => void;
}

/**
 * Color de un renglón de material en el Paso 2 de los asistentes de BOM y de SKU
 * de muestra, y en la edición de una BOM: el select, "Agregar otro color" (en el último renglón del material)
 * y los avisos, que nunca bloquean. El color es opcional: "Sin color" es lo de siempre.
 *
 * Un color ya usado en otro renglón del mismo material sale deshabilitado con su
 * motivo. Un material sin colores activos deja el select deshabilitado y lo dice,
 * aparte de "Cargando" y del error de carga.
 */
export function MaterialColorField({
  name,
  materialName,
  rows,
  index,
  colors,
  savedRows,
  currentColor,
  warnColorMix = true,
  error,
  disabled = false,
  onChange,
  onAddColor,
  onRemove,
  onRetryColors,
}: MaterialColorFieldProps) {
  const { componente, componente_variante: value } = rows[index];
  const stock = useVariantStock(value === currentColor?.id ? null : value);

  const options = colors.status === "ready" ? colors.options : [];
  const taken = takenColors(rows, index);
  const isLast = isLastMaterialRow(rows, index);
  const isRepeated = countMaterialRows(rows, componente) > 1;
  const noColors = colors.status === "ready" && options.length === 0;
  const hasPending = rows.some(
    (row) => row.componente === componente && row.componente_variante === COLOR_PENDING,
  );
  const hasUnusedColor = options.some((option) => option.id !== value && !taken.has(option.id));
  const addBlockedHint = hasPending
    ? PENDING_COLOR_HINT
    : options.length > 0 && !hasUnusedColor
      ? ALL_COLORS_USED_HINT
      : null;
  const mixWarning =
    warnColorMix && isLast ? colorMixWarning(rows, componente, materialName, savedRows) : null;
  // El color guardado que el catálogo ya no ofrece (su variante se dio de baja).
  const retiredColor =
    currentColor && !options.some((option) => option.id === currentColor.id) ? currentColor : null;
  // Elegido pero fuera de la lista (aún carga, falló o se dio de baja): el select
  // debe seguir diciendo que hay un color, no brincar a otra opción.
  const isMissing =
    value !== null &&
    value !== COLOR_PENDING &&
    value !== retiredColor?.id &&
    !options.some((o) => o.id === value);

  const usedSuffix = (variant: number | null) => (taken.has(variant) ? " (ya está en otro renglón)" : "");

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="w-full sm:w-64">
          <FormSelect
            label="Color"
            name={name}
            aria-label={`Color de ${materialName}, renglón ${index + 1}`}
            value={value === null ? WITHOUT_COLOR : String(value)}
            // Sin colores que ofrecer, un color ya elegido aún se puede quitar.
            disabled={disabled || colors.status !== "ready" || (noColors && !isMissing && !retiredColor)}
            onChange={(event) =>
              onChange(event.target.value === WITHOUT_COLOR ? null : Number(event.target.value))
            }
            error={error}
          >
            {value === COLOR_PENDING && (
              <option value={String(COLOR_PENDING)} disabled className={OPTION_CLASS}>
                Elegir color...
              </option>
            )}
            <option value={WITHOUT_COLOR} disabled={taken.has(null)} className={OPTION_CLASS}>
              {colors.status === "loading" ? "Cargando colores..." : `Sin color${usedSuffix(null)}`}
            </option>
            {retiredColor && (
              <option
                value={retiredColor.id}
                disabled={taken.has(retiredColor.id)}
                className={OPTION_CLASS}
              >
                {retiredColor.label}
                {colors.status === "ready" ? " (inactivo)" : ""}
                {usedSuffix(retiredColor.id)}
              </option>
            )}
            {isMissing && (
              <option value={String(value)} className={OPTION_CLASS}>
                {colors.status === "ready" ? "Color no disponible" : "Color ya elegido"}
              </option>
            )}
            {options.map((option) => (
              <option
                key={option.id}
                value={option.id}
                disabled={taken.has(option.id)}
                className={OPTION_CLASS}
              >
                {option.label}
                {usedSuffix(option.id)}
              </option>
            ))}
          </FormSelect>
        </div>
        {onRemove && isRepeated && (
          <button
            type="button"
            onClick={onRemove}
            disabled={disabled}
            aria-label={`Quitar el renglón ${index + 1} de ${materialName}`}
            className="py-3 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
          >
            Quitar
          </button>
        )}
      </div>

      {colors.status === "error" && (
        <p role="alert" className="text-xs font-medium text-red-600">
          No se pudieron cargar los colores.{" "}
          <button type="button" onClick={onRetryColors} className="font-semibold underline cursor-pointer">
            Reintentar
          </button>
        </p>
      )}
      {noColors && <p className={HINT_CLASS}>{NO_ACTIVE_COLORS_HINT}</p>}
      {stock === "out-of-stock" && (
        <p role="status" className={WARNING_CLASS}>
          {OUT_OF_STOCK_WARNING}
        </p>
      )}
      {stock === "unknown" && (
        <p className={HINT_CLASS}>No se pudo revisar la existencia de este color.</p>
      )}
      {mixWarning && (
        <p role="status" className={WARNING_CLASS}>
          {mixWarning}
        </p>
      )}
      {onAddColor && isLast && !noColors && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            type="button"
            onClick={onAddColor}
            disabled={disabled || hasPending || !hasUnusedColor}
            aria-label={`Agregar otro color de ${materialName}`}
            className={LINK_BUTTON_CLASS}
          >
            <PlusIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Agregar otro color
          </button>
          {addBlockedHint && <span className={HINT_CLASS}>{addBlockedHint}</span>}
        </div>
      )}
    </div>
  );
}
