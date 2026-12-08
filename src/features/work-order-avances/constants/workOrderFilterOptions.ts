import type { ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";

/**
 * Opciones fijas de los filtros de encabezado de los listados de OB, OR y OCM
 * (EC-1047). Los valores son los de `booleanParam` (`"true"` / `"false"`), que
 * van tal cual al backend.
 */
export const COBERTURA_OPTIONS: ColumnFilterOption[] = [
  { value: "true", label: "Cobertura completa" },
  { value: "false", label: "Cobertura parcial" },
];

export const OBSERVACIONES_OPTIONS: ColumnFilterOption[] = [
  { value: "true", label: "Con observaciones" },
  { value: "false", label: "Sin observaciones" },
];
