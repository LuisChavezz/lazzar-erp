"use client";

import type { Column } from "@tanstack/react-table";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { ALL_FILTER_OPTION, optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { QUOTE_STATUS_CONFIG } from "../constants/quoteStatus";
import { useQuoteFilterOptions } from "../hooks/useQuotesTable";
import type { QuoteClienteOption } from "../interfaces/quote-list.interface";
import {
  buildQuoteClienteFilterOptions,
  buildQuoteMonedaFilterOptions,
  buildQuoteVendedorFilterOptions,
} from "../utils/quoteFilterOptions";

/**
 * Encabezados con filtro de los listados de cotizaciones en MODO SERVIDOR
 * (Ventas y Mesa de Control). Cada columna declara la clave en
 * `meta.serverFilter`; aquí solo se pintan las opciones, FIJAS (el catálogo de
 * estatus de EC-751) o de un catálogo `opciones/` (todo lo visible), nunca de
 * las filas: la tabla solo tiene la página actual.
 *
 * Los `...FilterView` reciben el catálogo ya cargado: cada listado los
 * alimenta con SU `opciones/` (`cotizaciones/` o `mesa-control/`). Los
 * `Quote...HeaderFilter` son los de Ventas, ya ligados a su catálogo.
 */

type QuoteColumn<TData> = Column<TData, unknown>;

/** Estado de carga del catálogo que alimenta un encabezado. */
interface CatalogState {
  isLoading: boolean;
  isError: boolean;
}

/** El catálogo de estatus en el orden del tablero, con su punto; `statuses` lo acota. */
const estatusOptions = (statuses?: readonly number[]): ColumnFilterOption[] => [
  ALL_FILTER_OPTION,
  ...optionsFromConfig(
    statuses
      ? Object.fromEntries(
          Object.entries(QUOTE_STATUS_CONFIG).filter(([estatus]) =>
            statuses.includes(Number(estatus)),
          ),
        )
      : QUOTE_STATUS_CONFIG,
  ),
];

const ALL_ESTATUS_OPTIONS = estatusOptions();

/**
 * Estatus (`?estatus=`). Sin `statuses`, los cinco del catálogo (Ventas); con
 * ellos, solo esos (Mesa de Control: 2 y 5, los únicos de su listado).
 */
export function QuoteEstatusHeaderFilter<TData>({
  column,
  title,
  statuses,
}: {
  column: QuoteColumn<TData>;
  title: string;
  statuses?: readonly number[];
}) {
  return (
    <FilterHeader
      title={title}
      column={column}
      options={statuses ? estatusOptions(statuses) : ALL_ESTATUS_OPTIONS}
      label="estatus"
    />
  );
}

/** Cliente (`?cliente=<id>` o `sin_cliente`), con buscador: el catálogo es largo. */
export function QuoteClienteFilterView<TData>({
  column,
  title,
  options,
  isLoading,
  isError,
}: {
  column: QuoteColumn<TData>;
  title: string;
  options: readonly QuoteClienteOption[] | undefined;
} & CatalogState) {
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, ...buildQuoteClienteFilterOptions(options ?? [])]}
      label="cliente"
      searchable={{ placeholder: "Buscar cliente…" }}
      isLoading={isLoading}
      isError={isError}
    />
  );
}

/** Vendedor (`?vendedor=<id>` o `sin_vendedor`), con buscador. */
export function QuoteVendedorFilterView<TData>({
  column,
  title,
  options,
  isLoading,
  isError,
}: {
  column: QuoteColumn<TData>;
  title: string;
  options: readonly { value: number | string; label: string }[] | undefined;
} & CatalogState) {
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, ...buildQuoteVendedorFilterOptions(options ?? [])]}
      label="vendedor"
      searchable={{ placeholder: "Buscar vendedor…" }}
      isLoading={isLoading}
      isError={isError}
    />
  );
}

/** Moneda (`?moneda=<código>` o `sin_moneda`). */
export function QuoteMonedaFilterView<TData>({
  column,
  title,
  options,
  isLoading,
  isError,
}: {
  column: QuoteColumn<TData>;
  title: string;
  options: readonly { value: string; label: string }[] | undefined;
} & CatalogState) {
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, ...buildQuoteMonedaFilterOptions(options ?? [])]}
      label="moneda"
      isLoading={isLoading}
      isError={isError}
      menuAlign="end"
    />
  );
}

/** Cliente de Ventas, con el catálogo de `cotizaciones/opciones/`. */
export function QuoteClienteHeaderFilter<TData>({
  column,
  title,
}: {
  column: QuoteColumn<TData>;
  title: string;
}) {
  const { data, isLoading, isInitialError } = useQuoteFilterOptions();
  return (
    <QuoteClienteFilterView
      column={column}
      title={title}
      options={data?.cliente}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}
