"use client";

import { useId, useState, type ComponentType } from "react";
import {
  resolveDateRangeChange,
  type AppliedDateRange,
} from "@/src/utils/dateRangeChange";
import { parsePositiveId } from "@/src/utils/parsePositiveId";
import { Button } from "./Button";
import { DateParamInput } from "./DateParamInput";
import type { EntityFilterPickerProps } from "./EntityPickerFilterField";
import { FormSelect } from "./FormSelect";

/** Filtro por una entidad con id (cliente, proveedor, vendedor, usuario…). */
export interface DocumentListEntityFilter {
  /** Clave del filtro (`"cliente"`, `"vendedor"`). No es el `id` del campo. */
  name: string;
  label: string;
  /** Opción que quita el filtro ("Todos los clientes"). */
  allLabel: string;
  /** Id aplicado; `undefined` = sin filtro. */
  value: number | undefined;
  /**
   * Opciones del conjunto COMPLETO, nunca de las filas ya filtradas
   * (`buildDistinctFilterOptions` sobre la lista sin filtros).
   */
  options: readonly { value: string; label: string }[];
  /** Las opciones aún cargan: el campo se desactiva. */
  isLoading?: boolean;
  /**
   * Las opciones no se pudieron cargar: el texto va bajo el campo, para que un
   * selector sin opciones no aparente que no hay ninguna. El campo sigue activo
   * (se puede quitar el filtro).
   */
  optionsError?: string;
  /** Texto de un id aplicado (p. ej. por la URL) que no está en `options`. */
  fallbackLabel: (id: number) => string;
  onChange: (id: number | undefined) => void;
}

/**
 * Filtro por una entidad con SELECTOR EN EL SERVIDOR (EC-1140): en vez de un
 * `<select>` con opciones precargadas, `picker` pinta un campo que abre un
 * selector con búsqueda y resuelve la etiqueta del id aplicado
 * (`CustomerFilterPicker`, `SellerFilterPicker`).
 */
export interface DocumentListEntityPicker {
  /** Clave del filtro (`"cliente"`, `"vendedor"`). */
  name: string;
  /** Id aplicado; `undefined` = sin filtro. */
  value: number | undefined;
  onChange: (id: number | undefined) => void;
  /** Componente del campo, declarado a nivel de módulo (no dentro de un render). */
  picker: ComponentType<EntityFilterPickerProps>;
}

type DocumentListEntityField = DocumentListEntityFilter | DocumentListEntityPicker;

/** Filtro por rango de fechas: los valores ya APLICADOS ("AAAA-MM-DD"). */
export interface DocumentListDateFilter extends AppliedDateRange {
  onFromChange: (value: string | undefined) => void;
  onToChange: (value: string | undefined) => void;
  fromLabel?: string;
  toLabel?: string;
}

interface DocumentListFiltersProps {
  /** Sin él no se pintan las fechas. */
  dates?: DocumentListDateFilter;
  /** Contraparte del documento (cliente o proveedor). Sin él no se pinta. */
  tercero?: DocumentListEntityField;
  /** Responsable (vendedor o usuario). Sin él no se pinta. */
  responsable?: DocumentListEntityField;
  /** Hay algún filtro aplicado: muestra "Limpiar filtros". */
  hasActiveFilters: boolean;
  onClear: () => void;
}

const INVERTED_RANGE_MESSAGE =
  "La fecha inicial no puede ser posterior a la fecha final. El cambio no se aplicó.";

/**
 * Barra de filtros de un listado de documentos, arriba de la tabla: fechas,
 * tercero, responsable y "Limpiar filtros". No escribe la URL: cada listado le
 * conecta sus filtros (`useUrlFilters` o `useServerTable`) y omite los que no
 * tiene. Un filtro de tercero o responsable con `options` (`<select>`) es solo
 * presentación: la barra no consulta nada. Uno con `picker` (EC-1140) monta ese
 * componente, que sí consulta sus propios datos: busca en el servidor y resuelve
 * la etiqueta del id aplicado (`CustomerFilterPicker`, `SellerFilterPicker`).
 *
 * Un rango invertido no se aplica. `DateParamInput` devuelve el campo a su
 * valor al salir, así que el aviso se queda hasta que se vacía la fecha
 * rechazada, hasta el siguiente cambio válido (de cualquier filtro de la barra,
 * o del rango aplicado desde fuera) o hasta limpiar.
 *
 * Los `id` de los campos salen de `useId`, nunca del nombre del parámetro: en la
 * misma página puede haber otro control que se llame igual.
 */
export function DocumentListFilters({
  dates,
  tercero,
  responsable,
  hasActiveFilters,
  onClear,
}: DocumentListFiltersProps) {
  const fieldIdPrefix = useId();
  // Extremo cuya fecha se rechazó; `null` = sin aviso.
  const [rejectedSide, setRejectedSide] = useState<keyof AppliedDateRange | null>(null);
  // El rango aplicado cambió (también desde fuera: atrás/adelante, un enlace):
  // el aviso era de otro rango. Ajuste en RENDER, no en un efecto.
  const appliedRange = `${dates?.from ?? ""}|${dates?.to ?? ""}`;
  const [syncedRange, setSyncedRange] = useState(appliedRange);
  if (appliedRange !== syncedRange) {
    setSyncedRange(appliedRange);
    setRejectedSide(null);
  }

  const handleDateCommit = (
    filter: DocumentListDateFilter,
    side: keyof AppliedDateRange,
    value: string,
  ) => {
    const change = resolveDateRangeChange(filter, side, value);
    if (change === "ignored") return;
    setRejectedSide(change === "inverted" ? side : null);
    if (change !== "applied") return;
    const onChange = side === "from" ? filter.onFromChange : filter.onToChange;
    onChange(value || undefined);
  };

  // Vaciar la fecha rechazada deja un rango válido. Se mira al TECLEAR: al salir
  // del campo, `DateParamInput` confirma "" también sin que el usuario lo tocara.
  const handleDateInput = (side: keyof AppliedDateRange, value: string) => {
    if (value === "" && side === rejectedSide) setRejectedSide(null);
  };

  return (
    <div className="flex flex-wrap items-start gap-3">
      {dates && (
        <>
          <div
            className="w-full sm:w-44"
            onChange={(event) =>
              handleDateInput("from", (event.target as HTMLInputElement).value)
            }
          >
            <DateParamInput
              label={dates.fromLabel ?? "Desde"}
              name={`${fieldIdPrefix}-desde`}
              value={dates.from ?? ""}
              max={dates.to}
              onCommit={(value) => handleDateCommit(dates, "from", value)}
            />
          </div>
          <div
            className="w-full sm:w-44"
            onChange={(event) => handleDateInput("to", (event.target as HTMLInputElement).value)}
          >
            <DateParamInput
              label={dates.toLabel ?? "Hasta"}
              name={`${fieldIdPrefix}-hasta`}
              value={dates.to ?? ""}
              min={dates.from}
              onCommit={(value) => handleDateCommit(dates, "to", value)}
            />
          </div>
        </>
      )}
      {[tercero, responsable].map(
        (filter) =>
          filter && (
            <div key={filter.name} className="w-full sm:w-60">
              <EntityField
                filter={filter}
                onChange={(id) => {
                  setRejectedSide(null);
                  filter.onChange(id);
                }}
              />
            </div>
          ),
      )}
      {hasActiveFilters && (
        // Los campos se alinean arriba (un error crece hacia abajo): el botón
        // baja lo que ocupan sus etiquetas.
        <div className="sm:pt-7">
          <Button
            variant="secondary"
            onClick={() => {
              setRejectedSide(null);
              onClear();
            }}
          >
            Limpiar filtros
          </Button>
        </div>
      )}
      {rejectedSide && (
        <p
          role="alert"
          className="ml-1 basis-full text-xs font-medium text-red-600 dark:text-red-400"
        >
          {INVERTED_RANGE_MESSAGE}
        </p>
      )}
    </div>
  );
}

function EntityField({
  filter,
  onChange,
}: {
  filter: DocumentListEntityField;
  onChange: (id: number | undefined) => void;
}) {
  if ("picker" in filter) {
    const Picker = filter.picker;
    return <Picker value={filter.value} onChange={onChange} />;
  }
  return <EntitySelect filter={filter} onChange={onChange} />;
}

function EntitySelect({
  filter: { label, allLabel, value, options, isLoading, optionsError, fallbackLabel },
  onChange,
}: {
  filter: DocumentListEntityFilter;
  onChange: (id: number | undefined) => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const selected = value === undefined ? "" : String(value);
  // Un id de la URL que las opciones no traen se conserva como opción, para
  // que el select no aparente "Todos".
  const missingOption =
    value !== undefined && !options.some((option) => option.value === selected)
      ? [{ value: selected, label: fallbackLabel(value) }]
      : [];

  return (
    <>
      <FormSelect
        id={id}
        label={label}
        value={selected}
        disabled={isLoading}
        aria-describedby={optionsError ? errorId : undefined}
        onChange={(event) => onChange(parsePositiveId(event.target.value) ?? undefined)}
        options={[{ value: "", label: allLabel }, ...missingOption, ...options]}
      />
      {optionsError && (
        <p
          id={errorId}
          role="alert"
          className="ml-1 mt-1 text-xs font-medium text-red-600 dark:text-red-400"
        >
          {optionsError}
        </p>
      )}
    </>
  );
}
