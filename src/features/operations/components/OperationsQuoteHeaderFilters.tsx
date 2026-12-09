"use client";

import type { HeaderContext } from "@tanstack/react-table";
import { FilterHeader, useColumnServerFilter } from "@/src/components/ColumnHeaderFilter";
import {
  QuoteClienteFilterView,
  QuoteEstatusHeaderFilter,
  QuoteMonedaFilterView,
  QuoteVendedorFilterView,
} from "@/src/features/quotes/components/QuoteHeaderFilters";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { useOperationsQuoteFilterOptions } from "../hooks/useOperationsQuotesTable";
import type { OperationsQuote } from "../interfaces/operations-quote.interface";
import {
  IMPORTE_RANGE_OPTIONS,
  isSingleCurrency,
  OPERATIONS_QUOTE_ESTATUS_VALUES,
  PIEZAS_RANGE_OPTIONS,
  type OperationsQuoteRangeOption,
} from "../utils/operationsQuoteListParams";

/**
 * Encabezados con filtro del listado de Mesa de Control en MODO SERVIDOR
 * (EC-1073). Son componentes de MÓDULO que van tal cual en `header`
 * (`flexRender` los monta como componentes: una flecha nueva por render
 * remontaría el menú abierto). Toman el título de `meta.label` y se ligan a su
 * filtro por `meta.serverFilter`; las opciones salen de `mesa-control/opciones/`
 * o de listas fijas, nunca de las filas.
 */

type OperationsQuoteHeader = HeaderContext<OperationsQuote, unknown>;

const titleOf = ({ column }: OperationsQuoteHeader) => column.columnDef.meta?.label ?? column.id;

const MESA_ESTATUS = OPERATIONS_QUOTE_ESTATUS_VALUES.map(Number);

/** Estatus: solo En revisión y Cambios solicitados, los del listado. */
export function OperationsQuoteEstatusHeaderFilter(header: OperationsQuoteHeader) {
  return (
    <QuoteEstatusHeaderFilter column={header.column} title={titleOf(header)} statuses={MESA_ESTATUS} />
  );
}

export function OperationsQuoteClienteHeaderFilter(header: OperationsQuoteHeader) {
  const { data, isLoading, isInitialError } = useOperationsQuoteFilterOptions();
  return (
    <QuoteClienteFilterView
      column={header.column}
      title={titleOf(header)}
      options={data?.cliente}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

export function OperationsQuoteVendedorHeaderFilter(header: OperationsQuoteHeader) {
  const { data, isLoading, isInitialError } = useOperationsQuoteFilterOptions();
  return (
    <QuoteVendedorFilterView
      column={header.column}
      title={titleOf(header)}
      options={data?.vendedor}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

export function OperationsQuoteMonedaHeaderFilter(header: OperationsQuoteHeader) {
  const { data, isLoading, isInitialError } = useOperationsQuoteFilterOptions();
  return (
    <QuoteMonedaFilterView
      column={header.column}
      title={titleOf(header)}
      options={data?.moneda}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

const rangeOptions = (ranges: readonly OperationsQuoteRangeOption[]) => [
  ALL_FILTER_OPTION,
  ...ranges.map(({ value, label }) => ({ value, label })),
];

const PIEZAS_OPTIONS = rangeOptions(PIEZAS_RANGE_OPTIONS);
const IMPORTE_OPTIONS = rangeOptions(IMPORTE_RANGE_OPTIONS);

export function OperationsQuotePiezasHeaderFilter(header: OperationsQuoteHeader) {
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={PIEZAS_OPTIONS}
      label="rango de piezas"
    />
  );
}

/** Texto del filtro de importe deshabilitado. */
export const IMPORTE_RANGE_DISABLED_HINT = "Elige una moneda para filtrar por importe";

/**
 * Rango de importe sin IVA: solo con UNA moneda real elegida en la columna
 * Moneda, porque el backend compara el número sin mirar la moneda. Sin ella el
 * ícono queda deshabilitado con el motivo; el valor de la URL ya lo descarta
 * la definición de la tabla (`operationsQuotesDefinitionFor`).
 */
export function OperationsQuoteImporteHeaderFilter(header: OperationsQuoteHeader) {
  const { value: moneda } = useColumnServerFilter(header.column, "moneda");
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={IMPORTE_OPTIONS}
      label="rango de importe"
      menuAlign="end"
      disabledHint={isSingleCurrency(moneda) ? undefined : IMPORTE_RANGE_DISABLED_HINT}
    />
  );
}
