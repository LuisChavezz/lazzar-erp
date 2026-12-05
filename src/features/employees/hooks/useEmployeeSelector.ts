import { createCatalogSelectorHooks } from "@/src/hooks/createCatalogSelectorHooks";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { CATALOG_SELECTOR_MAX_IDS, toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { fetchAllSelectorPages, getSelectorOverflow } from "@/src/utils/fetchAllSelectorPages";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { mergeSelectorOptionsState } from "@/src/utils/selectorOptionsState";
import { getEmployeeSelector } from "../services/actions";
import type {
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

/** Llave del conjunto COMPLETO (todas las páginas) para unos filtros. */
export const allEmployeesSelectorQueryKey = (
  filters: Omit<EmployeeSelectorParams, "ids" | "limit" | "offset">,
) => ["employees", "selector", "all", toCatalogSelectorQuery(filters)] as const;

type EmployeeSelectorFilters = Pick<EmployeeSelectorParams, "activo" | "sucursal">;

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
 * UNA página llena del selector (500, el tope del backend) para un `<select>`
 * precargado, sin descargar el listado completo de `/hr/empleados/`. Si hay
 * más filas que las cargadas, `overflow` trae ambos números para avisarlo
 * (nunca se recorta en silencio).
 */
export const useEmployeeSelectorPage = (
  filters: EmployeeSelectorFilters = {},
  { enabled = true }: { enabled?: boolean } = {},
) => {
  const params: EmployeeSelectorParams = { ...filters, limit: CATALOG_SELECTOR_MAX_IDS };
  const { data, hasLoaded, isLoading, isInitialError, error, refetch } = useGuardedQuery(
    {
      queryKey: employeeSelectorQueryKey(params),
      queryFn: () => getEmployeeSelector(params),
      retry: retryUnlessClientError,
      enabled,
    },
    { toastId: "employee-options-refetch-error" },
  );

  return {
    employees: data?.results ?? [],
    overflow: getSelectorOverflow(data),
    hasLoaded,
    isLoading,
    isInitialError,
    error,
    refetch,
  };
};

/**
 * Opciones de empleado de un formulario: los ACTIVOS (una página llena) y, en
 * paralelo, los ya guardados en el registro por `?ids=` (un empleado dado de
 * baja no viene entre los activos, y uno fuera de la página tampoco).
 * `employeeById` junta los dos; `isLoading` espera a ambos para que el valor
 * guardado no aparezca primero como `Empleado #N`, e `isInitialError` falla
 * si cualquiera de los dos nunca cargó.
 */
export const useActiveEmployeeOptions = (currentIds: readonly (number | null | undefined)[] = []) => {
  const active = useEmployeeSelectorPage({ activo: "true" });
  const savedIds = currentIds.filter((id): id is number => typeof id === "number" && id > 0);
  const saved = useEmployeesByIds(savedIds);

  const employeeById = new Map<number, EmployeeSelectorItem>(saved.employeesById);
  for (const employee of active.employees) employeeById.set(employee.id, employee);

  return {
    activeEmployees: active.employees,
    employeeById,
    overflow: active.overflow,
    ...mergeSelectorOptionsState(
      active,
      saved,
      savedIds.length > 0,
      savedIds.some((id) => !active.employees.some((employee) => employee.id === id)),
    ),
  };
};

/**
 * TODAS las páginas del selector para unos filtros (el pase de lista necesita
 * a cada empleado, no una página). `total` es el `count` del backend.
 */
export const useAllEmployeesSelector = (filters: EmployeeSelectorFilters = {}) => {
  const { data, hasLoaded, isLoading, isInitialError, error, refetch } = useGuardedQuery(
    {
      queryKey: allEmployeesSelectorQueryKey(filters),
      queryFn: () => fetchAllSelectorPages(getEmployeeSelector, filters),
      retry: retryUnlessClientError,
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
