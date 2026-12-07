"use client";

import { useState, type ReactNode } from "react";
import { ItemPickerButton } from "@/src/components/ItemPickerButton";
import { MainDialog } from "@/src/components/MainDialog";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { satCodeLabel, type SatCodeOption } from "../interfaces/sat-code-option.interface";

/** Lo que se sabe de la clave guardada en el registro (`useCode` de `createSatCodeHooks`). */
export interface SavedSatCode {
  code: SatCodeOption | undefined;
  isLoading: boolean;
  /** La consulta falló sin haber cargado nunca (no un 404: ese vacía el campo). */
  isInitialError: boolean;
  /** 404: la clave se dio de baja (el catálogo solo sirve activas); el formulario vacía el campo. */
  isNotFound: boolean;
  isRetrying: boolean;
  retry: () => void;
}

interface SatCodePickerFieldProps {
  label: string;
  /** Id elegido en el formulario; `0` = sin clave. */
  value: number;
  /** La clave guardada en el registro, resuelta por su id. */
  saved: SavedSatCode;
  onChange: (option: SatCodeOption) => void;
  /** Solo si el campo es opcional: deja el campo sin clave ("Quitar clave"). */
  onClear?: () => void;
  error?: FormFieldError;
  disabled?: boolean;
  /** Cuerpo del diálogo (búsqueda del catálogo); se monta solo con el diálogo abierto. */
  renderSelector: (props: {
    selected: SatCodeOption | null;
    onConfirm: (option: SatCodeOption) => void;
    onCancel: () => void;
  }) => ReactNode;
}

/**
 * Campo de una clave SAT con selector apilado y búsqueda en el servidor
 * (EC-1041), en lugar de un `<select>` con el catálogo completo.
 *
 * El formulario solo guarda el id; el texto sale de la clave que se eligió
 * aquí o, si el id es el del registro, de `saved`. Si la consulta de la clave
 * guardada falla, el campo lo dice y ofrece "Reintentar" en vez de quedar en
 * blanco (aparentaría no tener clave) o mostrar el id interno (no es el código
 * SAT). El valor del formulario sigue siendo ese id: guardar lo reenvía igual.
 */
export function SatCodePickerField({
  label,
  value,
  saved,
  onChange,
  onClear,
  error,
  disabled,
  renderSelector,
}: SatCodePickerFieldProps) {
  const [open, setOpen] = useState(false);
  // La clave elegida en el selector: el formulario solo tiene su id.
  const [picked, setPicked] = useState<SatCodeOption | null>(null);

  const current =
    picked?.id === value ? picked : saved.code?.id === value ? saved.code : null;

  // Hay una clave guardada que no se pudo leer (y no se ha elegido otra).
  const savedUnavailable = current === null && value > 0 && saved.isInitialError;
  // La clave guardada se dio de baja y todavía no se eligió otra.
  const savedInactive = value <= 0 && saved.isNotFound;

  let selectedLabel: string | null = null;
  if (current) {
    selectedLabel = satCodeLabel(current);
  } else if (value > 0) {
    selectedLabel = saved.isLoading ? "Cargando clave..." : "Clave guardada";
  }

  return (
    <div className="w-full">
      <ItemPickerButton
        label={label}
        placeholder="Seleccionar..."
        selectedLabel={selectedLabel}
        onClick={() => setOpen(true)}
        error={error}
        disabled={disabled}
      />
      {savedUnavailable && (
        <div role="alert" className="mt-1 ml-1 flex flex-wrap items-center gap-x-2 text-xs">
          <span className="font-medium text-amber-700 dark:text-amber-400">
            No se pudo cargar la clave guardada. Se conserva al guardar.
          </span>
          <button
            type="button"
            onClick={saved.retry}
            disabled={saved.isRetrying || disabled}
            className="font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline"
          >
            {saved.isRetrying ? "Reintentando..." : "Reintentar"}
          </button>
        </div>
      )}
      {onClear && value > 0 && !savedUnavailable && (
        <button
          type="button"
          onClick={onClear}
          disabled={disabled}
          className="mt-1 ml-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline"
        >
          Quitar clave
        </button>
      )}
      {savedInactive && (
        <p role="alert" className="mt-1 ml-1 text-xs font-medium text-amber-700 dark:text-amber-400">
          La clave guardada ya no está activa; elige otra.
        </p>
      )}
      <MainDialog
        open={open}
        onOpenChange={setOpen}
        title=""
        maxWidth="560px"
        showCloseButton={false}
      >
        {/* Se remonta al reabrir: reinicia la búsqueda y la selección tentativa. */}
        {open &&
          renderSelector({
            selected: current,
            onConfirm: (option) => {
              setPicked(option);
              onChange(option);
              setOpen(false);
            },
            onCancel: () => setOpen(false),
          })}
      </MainDialog>
    </div>
  );
}
