import { useQuery } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useHasLoadedQuery } from "@/src/hooks/useHasLoadedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getCostCenters } from "../services/actions";
import type {
  CostCenter,
  CostCenterQueryParams,
} from "../interfaces/cost-center.interface";

/**
 * Raíz de la llave del recurso. Invalidar por este PREFIJO alcanza a todas las
 * vistas del catálogo sin importar sus parámetros: el listado y los selectores
 * de centro de costo de la póliza, que piden solo los activos. Cualquier
 * escritura de este módulo invalida por aquí, y el optimista de dar de
 * baja/reactivar escribe en cada variante bajo ella.
 */
export const COST_CENTERS_KEY_ROOT = ["centros-costo"] as const;

/**
 * Llave del listado de la pestaña (EC-1011). Lleva `"list"` para no chocar con
 * la de un selector: `["centros-costo", { activo: true }]` (Pólizas) es otra
 * entrada aunque algún día el listado filtrara por `activo`.
 */
export const COST_CENTERS_LIST_KEY = ["centros-costo", "list"] as const;

/**
 * Catálogo de centros de costo para los SELECTORES de otros módulos (Pólizas
 * pide `{ activo: true }`).
 *
 * `params` se manda tal cual al `get_queryset` y forma parte de la LLAVE DE
 * CACHÉ (`["centros-costo", params]`): cada vista del recurso es su propia
 * entrada y no se pisan. El listado de la pestaña usa `useCostCenterList`.
 *
 * OJO al omitir: `{ activo: false }` NO es "todos" — el backend devolvería solo
 * los inactivos (ver `CostCenterQueryParams`).
 */
export const useCostCenters = (params?: CostCenterQueryParams) => {
  const { data, isLoading, isError, errorUpdatedAt, error, refetch, isFetching } = useQuery<
    CostCenter[]
  >({
    queryKey: ["centros-costo", params ?? {}],
    queryFn: () => getCostCenters(params),
  });

  const { hasLoaded } = useHasLoadedQuery({
    data,
    isError,
    errorUpdatedAt,
    toastId: "centros-costo-refetch-error",
  });

  return {
    centrosCosto: data ?? [],
    hasLoaded,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  };
};

/**
 * Listado de la pestaña Centros de costo (EC-1011): el catálogo COMPLETO, con
 * los dados de baja, SIN parámetros. El filtro de estatus es de encabezado y se
 * aplica en memoria (decisión de EC-1011, como Pagos). Un 4xx no se reintenta.
 * No expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const useCostCenterList = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<CostCenter[]>(
      {
        queryKey: COST_CENTERS_LIST_KEY,
        queryFn: () => getCostCenters(),
        retry: retryUnlessClientError,
      },
      { toastId: "centros-costo-list-refetch-error" },
    );

  return {
    centrosCosto: data ?? [],
    hasLoaded,
    isLoading,
    isFetching,
    isInitialError,
    error,
    refetch,
  };
};
