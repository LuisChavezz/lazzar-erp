/**
 * Fila de `GET /hr/puestos/selector/` (EC-1036): sin `descripcion` ni
 * `salario_base` (el salario solo viene en `GET /hr/puestos/{id}/`).
 *
 * Sin `?ids=` y sin `?activo=` solo devuelve activos; con `?ids=` devuelve esos
 * ids aunque estén inactivos, siempre de la empresa activa.
 */
export interface PositionSelectorItem {
  id: number;
  nombre: string;
  area: number | null;
  area_nombre: string | null;
  activo: boolean;
}

/** `?activo=` del selector, mismo contrato que el de empleados. */
export type PositionSelectorActivo = "true" | "false" | "todos";

/** Parámetros del selector de puestos (todos opcionales; vacío = primera página de activos). */
export interface PositionSelectorParams {
  /** Subcadena en `nombre`. */
  q?: string;
  activo?: PositionSelectorActivo;
  /** Resuelve estos ids (máx. 500) aunque estén inactivos; ignora `q` y `activo`. */
  ids?: readonly number[];
  limit?: number;
  offset?: number;
}

/** Filtros de la petición del selector COMPLETO (`limit=all`). */
export type PositionSelectorFilters = Pick<PositionSelectorParams, "q" | "activo">;
