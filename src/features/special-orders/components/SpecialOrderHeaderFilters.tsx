"use client";

import { createContext, useContext, useState } from "react";
import type { HeaderContext } from "@tanstack/react-table";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { ServerSearchHeaderFilter } from "@/src/components/ServerSearchHeaderFilter";
import { useColumnServerFilter } from "@/src/components/ColumnHeaderFilter";
import { useDebounce } from "@/src/hooks/useDebounce";
import { MonthHeaderFilter } from "@/src/features/work-order-avances/components/WorkOrderHeaderFilters";
import {
  PEDIDO_CLASIFICACIONES,
  PEDIDO_CLASIFICACION_CONFIG,
} from "@/src/features/orders/constants/pedidoStatus";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { SIGUIENTE_PASO_CODES, type SpecialOrderTab } from "../constants/specialOrdersTable";
import { useSpecialOrderClientes } from "../hooks/useSpecialOrders";
import type { SpecialOrderListItem } from "../interfaces/special-order.interface";
import { SIGUIENTE_PASO_CONFIG } from "./SpecialOrderPriorityCells";

/**
 * Filtros de encabezado de pedidos especiales en MODO SERVIDOR (EC-1047). Son
 * componentes de MÓDULO (`flexRender` los monta como componentes: una función
 * nueva por render remontaría el menú abierto) y leen la pestaña y los
 * criterios de la tabla de `SpecialOrdersTableContext`.
 */
export const SpecialOrdersTableContext = createContext<{
  tab: SpecialOrderTab;
  criteria: Readonly<Record<string, string>>;
}>({ tab: "proceso", criteria: {} });

type Header = HeaderContext<SpecialOrderListItem, unknown>;

const ATRASADO_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  { value: "true", label: "Atrasados" },
  { value: "false", label: "Sin alerta" },
];

/** Folio: la alerta de 24 h (`atrasado`). */
export function AtrasadoHeaderFilter({ column }: Header) {
  return <FilterHeader title="Folio" column={column} options={ATRASADO_OPTIONS} label="prioridad" />;
}

const CLASIFICACION_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  ...PEDIDO_CLASIFICACIONES.map((code) => ({ value: code, label: PEDIDO_CLASIFICACION_CONFIG[code].label })),
];

export function ClasificacionHeaderFilter({ column }: Header) {
  return <FilterHeader title="Clasificación" column={column} options={CLASIFICACION_OPTIONS} label="clasificación" />;
}

const SIGUIENTE_PASO_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  ...SIGUIENTE_PASO_CODES.map((code) => ({ value: code, label: SIGUIENTE_PASO_CONFIG[code].label })),
];

export function SiguientePasoHeaderFilter({ column }: Header) {
  return (
    <FilterHeader title="Siguiente paso" column={column} options={SIGUIENTE_PASO_OPTIONS} label="siguiente paso" />
  );
}

/** Mes de confirmación (`fecha_confirmacion_mes`). */
export function MesConfirmacionHeaderFilter({ column }: Header) {
  return <MonthHeaderFilter column={column as never} title="Fecha confirmada" />;
}

/**
 * Cliente (`cliente_nombre`, igualdad exacta): las opciones salen de
 * `clientes/` buscando en el servidor, con los filtros de la tabla salvo el
 * propio cliente. El valor ES el nombre, así que la opción elegida se arma de
 * la URL sin otra consulta. Solo busca con el menú abierto.
 */
export function ClienteHeaderFilter({ column }: Header) {
  const { tab, criteria } = useContext(SpecialOrdersTableContext);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 300);
  const { value } = useColumnServerFilter(column);
  const clientes = useSpecialOrderClientes(tab, criteria, debouncedQuery, open);
  const results = (clientes.data?.clientes ?? []).map((nombre) => ({ value: nombre, label: nombre }));
  return (
    <ServerSearchHeaderFilter
      column={column}
      title="Cliente"
      label="cliente"
      placeholder="Buscar cliente…"
      search={{
        setSearch: setQuery,
        results,
        // `clientes/` no da el total: con `truncado`, quien busca acota escribiendo.
        total: undefined,
        isSearching: open && (clientes.isFetching || query !== debouncedQuery),
        isError: clientes.isInitialError,
      }}
      selected={value ? { value, label: value } : undefined}
      onOpenChange={setOpen}
    />
  );
}
