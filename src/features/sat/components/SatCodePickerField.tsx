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
}

interface SatCodePickerFieldProps {
  label: string;
  /** Id elegido en el formulario; `0` = sin clave. */
  value: number;
  /** La clave guardada en el registro, resuelta por su id. */
  saved: SavedSatCode;
  onChange: (option: SatCodeOption) => void;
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
 * aquí o, si el id es el del registro, de `saved`. Si no se puede resolver
 * (falló la consulta), se muestra el id para no dejar el campo en blanco
 * aparentando que no tiene clave.
 */
export function SatCodePickerField({
  label,
  value,
  saved,
  onChange,
  error,
  disabled,
  renderSelector,
}: SatCodePickerFieldProps) {
  const [open, setOpen] = useState(false);
  // La clave elegida en el selector: el formulario solo tiene su id.
  const [picked, setPicked] = useState<SatCodeOption | null>(null);

  const current =
    picked?.id === value ? picked : saved.code?.id === value ? saved.code : null;

  let selectedLabel: string | null = null;
  if (current) {
    selectedLabel = satCodeLabel(current);
  } else if (value > 0) {
    selectedLabel = saved.isLoading ? "Cargando clave..." : `Clave #${value}`;
  }

  return (
    <>
      <ItemPickerButton
        label={label}
        placeholder="Seleccionar..."
        selectedLabel={selectedLabel}
        onClick={() => setOpen(true)}
        error={error}
        disabled={disabled}
      />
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
    </>
  );
}
