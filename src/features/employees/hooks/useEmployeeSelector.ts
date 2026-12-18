import { createCatalogSelectorHooks } from "@/src/hooks/createCatalogSelectorHooks";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { mergeSelectorOptionsState } from "@/src/utils/selectorOptionsState";
import { getAllEmployeeSelector, getEmployeeSelector } from "../services/actions";
import type {
  EmployeeSelectorFilters,
  EmployeeSelectorItem,
  EmployeeSelectorParams,
} from "../interfaces/employee-selector.interface";

/**
 * Llave de `GET /hr/empleados/selector/`. Cuelga del prefijo `["employees"]`,
 * así que las mutaciones de empleados que ya invalidan ese prefijo (alta,
 * edición, baja y reactivación) también refrescan el selector. El segmento
 * `"selector"` evita chocar con el listado (`["employees"]`) y el detalle
 * (`["employees", id]`). Los parámetros van normalizados: dos peticiones
 * iguales comparten llave.
 */
export const employeeSelectorQueryKey = (params: EmployeeSelectorParams) =>
  ["employees", "selector", toCatalogSelectorQuery(params)] as const;

/**
 * `sucursal: []` es "ninguna sucursal", pero `toCatalogSelectorQuery` omite los
 * arreglos vacíos y el backend lee esa ausencia como "toda la empresa".
 */
const hasNoSucursales = ({ sucursal }: EmployeeSelectorFilters) => sucursal?.length === 0;

/**
 * Llave del conjunto COMPLETO (`limit=all`) para unos filtros. Sin sucursales
 * lleva una propia: no debe leer de la caché a toda la empresa.
 */
export const allEmployeesSelectorQueryKey = (filters: EmployeeSelectorFilters) =>
  [
    "employees",
    "selector",
    "all",
    hasNoSucursales(filters)
      ? { ...toCatalogSelectorQuery(filters), sucursal: "none" }
      : toCatalogSelectorQuery(filters),
  ] as const;

const employeeSelector = createCatalogSelectorHooks<EmployeeSelectorItem, EmployeeSelectorParams>({
  queryKey: employeeSelectorQueryKey,
  fetcher: getEmployeeSelector,
  toastIds: {
    search: "employee-search-refetch-error",
    total: "employee-total-refetch-error",
    byIds: "employees-by-ids-refetch-error",
  },
  searchErrorMessage:
    "No se pudo actualizar la búsqueda de empleados. Mostrando los resultados anteriores.",
});

/**
 * Empleados YA elegidos, por id (`?ids=`): el backend los devuelve aunque
 * estén inactivos, siempre de la empresa activa. Sin ids no consulta.
 */
export const useEmployeesByIds = (ids: readonly number[]) => {
  const { itemsById, isResolved, isLoading, isInitialError } = employeeSelector.useByIds(ids);
  return { employeesById: itemsById, isResolved, isLoading, isInitialError };
};

/**
 * TODOS los empleados del selector para unos filtros, en una petición
 * (`limit=all`, EC-1147). `total` es el `count` del backend. Con
 * `sucursal: []` no consulta y devuelve la lista vacía.
 */
export const useAllEmployeesSelector = (filters: EmployeeSelectorFilters = {}) => {
  const { data, hasLoaded, isLoading, isInitialError, error, refetch } = useGuardedQuery(
    {
      queryKey: allEmployeesSelectorQueryKey(filters),
      queryFn: () => getAllEmployeeSelector(filters),
      retry: retryUnlessClientError,
      enabled: !hasNoSucursales(filters),
    },
    { toastId: "all-employees-refetch-error" },
  );

  return {
    employees: data?.results ?? [],
    total: data?.count,
    hasLoaded,
    isLoading,
    isInitialError,
    error,
    refetch,
  };
};

/**
 * Opciones de empleado de un formulario: TODOS los ACTIVOS y, en
 * paralelo, los ya guardados en el registro por `?ids=` (un empleado dado de
 * baja no viene entre los activos).
 * `employeeById` junta los dos; `isLoading` espera a ambos para que el valor
 * guardado no aparezca primero como `Empleado #N`, e `isInitialError` falla
 * si cualquiera de los dos nunca cargó.
 */
export const useActiveEmployeeOptions = (currentIds: readonly (number | null | undefined)[] = []) => {
  const active = useAllEmployeesSelector({ activo: "true" });
  const savedIds = currentIds.filter((id): id is number => typeof id === "number" && id > 0);
  const saved = useEmployeesByIds(savedIds);

  const employeeById = new Map<number, EmployeeSelectorItem>(saved.employeesById);
  for (const employee of active.employees) employeeById.set(employee.id, employee);

  return {
    activeEmployees: active.employees,
    employeeById,
    ...mergeSelectorOptionsState(
      active,
      saved,
      savedIds.length > 0,
      savedIds.some((id) => !active.employees.some((employee) => employee.id === id)),
    ),
  };
};
