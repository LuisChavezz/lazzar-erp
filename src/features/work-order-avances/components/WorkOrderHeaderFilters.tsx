"use client";

import { createContext, useContext } from "react";
import type { HeaderContext } from "@tanstack/react-table";
import { FilterHeader, useColumnServerFilter, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { useClientNow } from "@/src/hooks/useClientNow";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { useUserCatalog } from "@/src/features/users/hooks/useUserCatalog";
import { ALL_FILTER_OPTION, buildMonthFilterOptions } from "@/src/utils/columnFilterOptions";
import { getMexicoTodayDate } from "@/src/utils/mexicoTime";
import { COBERTURA_OPTIONS, OBSERVACIONES_OPTIONS } from "../constants/workOrderFilterOptions";

/**
 * Filtros de encabezado de los listados en MODO SERVIDOR de Producción
 * (EC-1047). Cada uno se liga a su filtro de servidor por `meta.serverFilter`
 * de la columna y toma su título de `meta.label`; las opciones salen de un
 * catálogo o de una lista fija, nunca de las filas (la tabla solo tiene una
 * página).
 *
 * Son componentes de MÓDULO que se ponen tal cual en `header`: `flexRender` los
 * monta como componentes, y una función nueva por render (una flecha dentro de
 * la fábrica de columnas) remontaría el menú abierto y perdería lo tecleado.
 * Lo que depende de la pestaña (las opciones de estatus) llega por
 * `WorkOrderListContext`.
 */

// Los encabezados sirven a filas de distintos tipos: no leen la fila.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyHeader = HeaderContext<any, unknown>;

/**
 * Lo que las columnas leen de la vista que las monta: el destino de "Ver
 * detalles" y las opciones de estatus de la pestaña vigente. Así las
 * definiciones de columnas son constantes de módulo.
 */
export interface WorkOrderListContextValue {
  onViewDetails: (id: number) => void;
  statusOptions: ColumnFilterOption[];
}

export const WorkOrderListContext = createContext<WorkOrderListContextValue>({
  onViewDetails: () => {},
  statusOptions: [],
});

export const useWorkOrderListContext = () => useContext(WorkOrderListContext);

const titleOf = ({ column }: AnyHeader) => column.columnDef.meta?.label ?? column.id;

/** Estatus: uno de los de la pestaña vigente (`WorkOrderListContext`). */
export function StatusHeaderFilter(header: AnyHeader) {
  const { statusOptions } = useWorkOrderListContext();
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={[ALL_FILTER_OPTION, ...statusOptions]}
      label="estatus"
    />
  );
}

/** Cobertura completa / parcial (`cobertura`, OB y OR). */
export function CoberturaHeaderFilter(header: AnyHeader) {
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={[ALL_FILTER_OPTION, ...COBERTURA_OPTIONS]}
      label="cobertura"
    />
  );
}

/** Con / sin observaciones (`con_observaciones`). */
export function ObservacionesHeaderFilter(header: AnyHeader) {
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={[ALL_FILTER_OPTION, ...OBSERVACIONES_OPTIONS]}
      label="observaciones"
      menuAlign="end"
    />
  );
}

/** Meses que ofrece el filtro: el actual y los anteriores, hasta dos años. */
const MONTHS_BACK = 24;

/**
 * `AAAA-MM` de los últimos `MONTHS_BACK` meses (el de México de `now`, el más
 * reciente primero), más `active` si la URL trae uno fuera de ese rango. Sin
 * `now` (prerender e hidratación) solo `active`: el menú se llena al montar.
 */
export const workOrderMonthKeys = (now: number | null, active: string | undefined): string[] => {
  const keys: string[] = [];
  if (now !== null) {
    const [year, month] = getMexicoTodayDate(new Date(now)).split("-").map(Number);
    for (let i = 0; i < MONTHS_BACK; i += 1) {
      const date = new Date(Date.UTC(year, month - 1 - i, 1));
      keys.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
    }
  }
  if (active && !keys.includes(active)) keys.push(active);
  return keys;
};

/** Mes (`AAAA-MM`) de una fecha: alta, inicio, fin o confirmación, según la columna. */
export function MonthHeaderFilter(header: AnyHeader) {
  const now = useClientNow();
  const { value } = useColumnServerFilter(header.column);
  // `buildMonthFilterOptions` lee fechas: el día 1 de cada mes da su etiqueta.
  const options = buildMonthFilterOptions(workOrderMonthKeys(now, value).map((key) => `${key}-01`));
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={[ALL_FILTER_OPTION, ...options]}
      label="mes"
    />
  );
}

/**
 * Operador (`usuario_asignado`), con `GET /usuarios/catalogo/`: lo puede leer
 * cualquier usuario autenticado (el listado `GET /usuarios/` exige permiso de
 * Usuarios y le daría 403 a Producción). Solo trae usuarios ACTIVOS: un
 * operador dado de baja que siga en la URL se conserva como opción elegida.
 */
export function OperatorHeaderFilter(header: AnyHeader) {
  const { users, isLoading, isInitialError } = useUserCatalog(useSessionCompanyId());
  const options = users
    .map((user) => ({ value: String(user.id), label: user.nombre_completo }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={[ALL_FILTER_OPTION, ...options]}
      label="operador"
      searchable={{ placeholder: "Buscar operador…" }}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

/** Sucursal (`sucursal`), con las sucursales del usuario en la empresa de la sesión. */
export function BranchHeaderFilter(header: AnyHeader) {
  const { branches, isLoading, isInitialError } = useCompanyBranches(useSessionCompanyId());
  const options = branches
    .map((branch) => ({ value: String(branch.id), label: branch.nombre }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
  return (
    <FilterHeader
      title={titleOf(header)}
      column={header.column}
      options={[ALL_FILTER_OPTION, ...options]}
      label="sucursal"
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}
