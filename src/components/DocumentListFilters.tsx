"use client";

import { useState } from "react";
import {
  resolveDateRangeChange,
  type AppliedDateRange,
} from "@/src/utils/dateRangeChange";
import { parsePositiveId } from "@/src/utils/parsePositiveId";
import { Button } from "./Button";
import { DateParamInput } from "./DateParamInput";
import { FormSelect } from "./FormSelect";

/** Filtro por una entidad con id (cliente, proveedor, vendedor, usuario…). */
export interface DocumentListEntityFilter {
  /** Nombre del campo: el del parámetro del endpoint (`"cliente"`, `"vendedor"`). */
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
  /** Texto de un id aplicado (p. ej. por la URL) que no está en `options`. */
  fallbackLabel: (id: number) => string;
  onChange: (id: number | undefined) => void;
}

/** Filtro por rango de fechas: los valores ya APLICADOS ("AAAA-MM-DD"). */
export interface DocumentListDateFilter extends AppliedDateRange {
  onFromChange: (value: string | undefined) => void;
  onToChange: (value: string | undefined) => void;
  /** Nombres de los campos: los de los parámetros del endpoint. */
  fromName?: string;
  toName?: string;
  fromLabel?: string;
  toLabel?: string;
}

interface DocumentListFiltersProps {
  /** Sin él no se pintan las fechas. */
  dates?: DocumentListDateFilter;
  /** Contraparte del documento (cliente o proveedor). Sin él no se pinta. */
  tercero?: DocumentListEntityFilter;
  /** Responsable (vendedor o usuario). Sin él no se pinta. */
  responsable?: DocumentListEntityFilter;
  /** Hay algún filtro aplicado: muestra "Limpiar filtros". */
  hasActiveFilters: boolean;
  onClear: () => void;
}

const INVERTED_RANGE_MESSAGE =
  "La fecha inicial no puede ser posterior a la fecha final. El cambio no se aplicó.";

/**
 * Barra de filtros de un listado de documentos, arriba de la tabla: fechas,
 * tercero, responsable y "Limpiar filtros". Solo presentación: no consulta
 * datos ni escribe la URL. Cada listado le conecta sus filtros (`useUrlFilters`
 * o `useServerTable`) y sus opciones, y omite los que no tiene.
 *
 * Un rango invertido no se aplica. `DateParamInput` devuelve el campo a su
 * valor al salir, así que el aviso se queda hasta el siguiente cambio válido
 * (de cualquier filtro de la barra, o del rango aplicado desde fuera) o hasta
 * limpiar.
 */
export function DocumentListFilters({
  dates,
  tercero,
  responsable,
  hasActiveFilters,
  onClear,
}: DocumentListFiltersProps) {
  const [isRangeInverted, setIsRangeInverted] = useState(false);
  // El rango aplicado cambió (también desde fuera: atrás/adelante, un enlace):
  // el aviso era de otro rango. Ajuste en RENDER, no en un efecto.
  const appliedRange = `${dates?.from ?? ""}|${dates?.to ?? ""}`;
  const [syncedRange, setSyncedRange] = useState(appliedRange);
  if (appliedRange !== syncedRange) {
    setSyncedRange(appliedRange);
    setIsRangeInverted(false);
  }

  const handleDateCommit = (
    filter: DocumentListDateFilter,
    side: keyof AppliedDateRange,
    value: string,
  ) => {
    const change = resolveDateRangeChange(filter, side, value);
    if (change === "ignored") return;
    setIsRangeInverted(change === "inverted");
    if (change !== "applied") return;
    const onChange = side === "from" ? filter.onFromChange : filter.onToChange;
    onChange(value || undefined);
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      {dates && (
        <>
          <div className="w-full sm:w-44">
            <DateParamInput
              label={dates.fromLabel ?? "Desde"}
              name={dates.fromName ?? "fecha_desde"}
              value={dates.from ?? ""}
              max={dates.to}
              onCommit={(value) => handleDateCommit(dates, "from", value)}
            />
          </div>
          <div className="w-full sm:w-44">
            <DateParamInput
              label={dates.toLabel ?? "Hasta"}
              name={dates.toName ?? "fecha_hasta"}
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
              <EntitySelect
                filter={filter}
                onChange={(id) => {
                  setIsRangeInverted(false);
                  filter.onChange(id);
                }}
              />
            </div>
          ),
      )}
      {hasActiveFilters && (
        <Button
          variant="secondary"
          onClick={() => {
            setIsRangeInverted(false);
            onClear();
          }}
        >
          Limpiar filtros
        </Button>
      )}
      {isRangeInverted && (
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

function EntitySelect({
  filter: { name, label, allLabel, value, options, isLoading, fallbackLabel },
  onChange,
}: {
  filter: DocumentListEntityFilter;
  onChange: (id: number | undefined) => void;
}) {
  const selected = value === undefined ? "" : String(value);
  // Un id de la URL que las opciones no traen se conserva como opción, para
  // que el select no aparente "Todos".
  const missingOption =
    value !== undefined && !options.some((option) => option.value === selected)
      ? [{ value: selected, label: fallbackLabel(value) }]
      : [];

  return (
    <FormSelect
      label={label}
      name={name}
      value={selected}
      disabled={isLoading}
      onChange={(event) => onChange(parsePositiveId(event.target.value) ?? undefined)}
      options={[{ value: "", label: allLabel }, ...missingOption, ...options]}
    />
  );
}
