/**
 * Fila de `GET /hr/empleados/selector/` (EC-1036): lo que leen los selectores y
 * el pase de lista, sin datos sensibles (ni identificaciones, banco, salud,
 * domicilio ni contacto). `sucursal`, `departamento`, `puesto` y `turno` son
 * ids, como en `Employee`. No trae `empresa`: es la empresa activa de la sesión.
 *
 * Sin `?ids=` y sin `?activo=` solo devuelve activos; con `?ids=` devuelve esos
 * ids aunque estén inactivos, siempre de la empresa activa.
 */
export interface EmployeeSelectorItem {
  id: number;
  numero_empleado: string;
  nombre: string;
  apellido_paterno: string;
  apellido_materno: string;
  /** `Empleado.nombre_completo` del backend: el mismo texto que `getEmployeeFullName`. */
  nombre_completo: string;
  activo: boolean;
  sucursal: number;
  departamento: number;
  puesto: number;
  turno: number | null;
}

/**
 * `?activo=` del selector: sin él (o `"true"`), solo activos; `"false"`, solo
 * inactivos; `"todos"`, ambos. Cualquier otro valor es 400.
 */
export type EmployeeSelectorActivo = "true" | "false" | "todos";

/** Parámetros del selector de empleados (todos opcionales; vacío = primera página de activos). */
export interface EmployeeSelectorParams {
  /** Cada palabra en nombre, apellidos o número de empleado (nunca CURP, RFC ni NSS). */
  q?: string;
  activo?: EmployeeSelectorActivo;
  /**
   * Ids de sucursal (viajan como `1,3`). OJO: el backend lee un `sucursal`
   * vacío como "sin filtro" y devuelve a toda la empresa.
   */
  sucursal?: readonly number[];
  /**
   * Resuelve estos ids (máx. 500) aunque estén inactivos; el backend ignora
   * entonces `q` y los filtros, y sin `limit` los devuelve todos en una página.
   */
  ids?: readonly number[];
  limit?: number;
  offset?: number;
}

/** Filtros de la petición del selector COMPLETO (`limit=all`). */
export type EmployeeSelectorFilters = Pick<EmployeeSelectorParams, "q" | "activo" | "sucursal">;
