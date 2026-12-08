"use client";

import type { Column } from "@tanstack/react-table";
import { FilterHeader, useColumnServerFilter, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { useClientNow } from "@/src/hooks/useClientNow";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { useUsers } from "@/src/features/users/hooks/useUsers";
import type { User } from "@/src/features/users/interfaces/user.interface";
import { ALL_FILTER_OPTION, buildMonthFilterOptions } from "@/src/utils/columnFilterOptions";
import { getMexicoTodayDate } from "@/src/utils/mexicoTime";

/**
 * Filtros de encabezado de los listados de OB, OR y OCM en MODO SERVIDOR
 * (EC-1047). Cada uno se liga a su filtro de servidor por `meta.serverFilter`
 * de la columna; las opciones salen de un catálogo o de una lista fija, nunca
 * de las filas (la tabla solo tiene una página). Son componentes de MÓDULO:
 * `flexRender` los monta como componentes y una función nueva por render
 * remontaría el menú.
 */

type AnyColumn = Column<never, unknown>;

/** Opciones fijas (estatus de la pestaña, con / sin). */
export function FixedHeaderFilter({
  column,
  title,
  label,
  options,
  menuAlign,
}: {
  column: AnyColumn;
  title: string;
  label: string;
  options: ColumnFilterOption[];
  menuAlign?: "start" | "end";
}) {
  return (
    <FilterHeader title={title} column={column} options={[ALL_FILTER_OPTION, ...options]} label={label} menuAlign={menuAlign} />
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

/** Mes de alta (`?mes=AAAA-MM`). */
export function MonthHeaderFilter({ column, title }: { column: AnyColumn; title: string }) {
  const now = useClientNow();
  const { value } = useColumnServerFilter(column);
  // `buildMonthFilterOptions` lee fechas: el día 1 de cada mes da su etiqueta.
  const options = buildMonthFilterOptions(workOrderMonthKeys(now, value).map((key) => `${key}-01`));
  return <FilterHeader title={title} column={column} options={[ALL_FILTER_OPTION, ...options]} label="mes" />;
}

/** Nombre del usuario con el criterio del backend (`usuario_nombre`): nombre completo o email. */
const userLabel = (user: User): string => {
  const fullName = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim();
  return fullName !== "" ? fullName : user.email;
};

/**
 * Operador (`usuario_asignado`), con el catálogo de usuarios de la empresa
 * (`GET /usuarios/`, solo autenticado). Incluye los inactivos: una orden vieja
 * puede seguir asignada a uno.
 */
export function OperatorHeaderFilter({ column, title }: { column: AnyColumn; title: string }) {
  const { data, isLoading, isInitialError } = useUsers();
  const options = (data ?? [])
    .map((user) => ({ value: String(user.id), label: userLabel(user) }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, ...options]}
      label="operador"
      searchable={{ placeholder: "Buscar operador…" }}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

/** Sucursal (`sucursal`), con las sucursales del usuario en la empresa de la sesión. */
export function BranchHeaderFilter({ column, title }: { column: AnyColumn; title: string }) {
  const { branches, isLoading, isInitialError } = useCompanyBranches(useSessionCompanyId());
  const options = branches
    .map((branch) => ({ value: String(branch.id), label: branch.nombre }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, ...options]}
      label="sucursal"
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}
