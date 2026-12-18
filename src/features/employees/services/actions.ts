import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import type { Employee, EmployeePayload } from "../interfaces/employee.interface";
import type {
  EmployeeSelectorFilters,
  EmployeeSelectorItem,
  EmployeeSelectorParams,
} from "../interfaces/employee-selector.interface";

/**
 * Listado COMPLETO de empleados (45 campos, con datos sensibles). Solo para la
 * pantalla de Empleados; las demás usan `getEmployeeSelector` (EC-1037).
 */
export const getEmployees = async (): Promise<Employee[]> => {
  const { data } = await v1_api.get<Employee[]>("/hr/empleados/");
  return data;
};

/**
 * Selector ligero de empleados (`GET /hr/empleados/selector/`, EC-1036):
 * siempre paginado (`{count, next, previous, results}`, 50 por defecto, tope
 * 500). Los parámetros viajan normalizados por `toCatalogSelectorQuery`.
 */
export const getEmployeeSelector = async (
  params: EmployeeSelectorParams,
): Promise<PaginatedListResponse<EmployeeSelectorItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<EmployeeSelectorItem>>(
    "/hr/empleados/selector/",
    { params: toCatalogSelectorQuery(params) },
  );
  return data;
};

/**
 * TODOS los empleados que cumplen los filtros, en una sola petición
 * (`limit=all`, EC-1147). Solo lo aceptan los selectores de RH: los demás
 * `selector/` del ERP responden 400, por eso `"all"` no está en sus parámetros.
 */
export const getAllEmployeeSelector = async (
  filters: EmployeeSelectorFilters,
): Promise<PaginatedListResponse<EmployeeSelectorItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<EmployeeSelectorItem>>(
    "/hr/empleados/selector/",
    { params: { ...toCatalogSelectorQuery(filters), limit: "all" } },
  );
  return data;
};

export const getEmployee = async (id: number): Promise<Employee> => {
  const { data } = await v1_api.get<Employee>(`/hr/empleados/${id}/`);
  return data;
};

export const createEmployee = async (employee: EmployeePayload): Promise<Employee> => {
  const { data } = await v1_api.post<Employee>("/hr/empleados/", employee);
  return data;
};

/**
 * Edición parcial: PATCH, nunca PUT.
 *
 * El modelo `Empleado` del backend tiene bastantes más campos de los que este
 * frontend administra (domicilio, datos bancarios, contacto de emergencia,
 * turno...). Con PUT, todo campo ausente del cuerpo se reemplaza — y como esos
 * campos son opcionales, se vaciarían en silencio en cada edición. Con PATCH
 * solo se actualiza lo que se envía y el resto queda intacto.
 */
export const updateEmployee = async (
  id: number,
  employee: EmployeePayload
): Promise<Employee> => {
  const { data } = await v1_api.patch<Employee>(`/hr/empleados/${id}/`, employee);
  return data;
};

/**
 * Reactiva un empleado dado de baja.
 *
 * El cuerpo lleva SOLO `activo`. El modelo del backend limpia `fecha_baja` por
 * su cuenta en la transición inactivo → activo, así que mandarla desde aquí
 * duplicaría esa regla y abriría la puerta a que las dos versiones discrepen.
 */
export const reactivateEmployee = async (id: number): Promise<Employee> => {
  const { data } = await v1_api.patch<Employee>(`/hr/empleados/${id}/`, { activo: true });
  return data;
};

export const deleteEmployee = async (id: number): Promise<void> => {
  await v1_api.delete(`/hr/empleados/${id}/`);
};
