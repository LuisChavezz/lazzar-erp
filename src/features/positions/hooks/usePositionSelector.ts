import { createCatalogSelectorHooks } from "@/src/hooks/createCatalogSelectorHooks";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { mergeSelectorOptionsState } from "@/src/utils/selectorOptionsState";
import { getAllPositionSelector, getPositionSelector } from "../services/actions";
import type {
  PositionSelectorFilters,
  PositionSelectorItem,
  PositionSelectorParams,
} from "../interfaces/position-selector.interface";

/**
 * Llave de `GET /hr/puestos/selector/`. Cuelga del prefijo `["positions"]`,
 * que ya invalidan el alta, la edición y la baja de puestos. El segmento
 * `"selector"` evita chocar con el listado (`["positions"]`) y el detalle
 * (`["positions", id]`).
 */
export const positionSelectorQueryKey = (params: PositionSelectorParams) =>
  ["positions", "selector", toCatalogSelectorQuery(params)] as const;

/** Llave del conjunto COMPLETO (`limit=all`) para unos filtros. */
export const allPositionsSelectorQueryKey = (filters: PositionSelectorFilters) =>
  ["positions", "selector", "all", toCatalogSelectorQuery(filters)] as const;

const ACTIVE_POSITIONS: PositionSelectorFilters = { activo: "true" };

const positionSelector = createCatalogSelectorHooks<PositionSelectorItem, PositionSelectorParams>({
  queryKey: positionSelectorQueryKey,
  fetcher: getPositionSelector,
  toastIds: {
    search: "position-search-refetch-error",
    total: "position-total-refetch-error",
    byIds: "positions-by-ids-refetch-error",
  },
  searchErrorMessage:
    "No se pudo actualizar la búsqueda de puestos. Mostrando los resultados anteriores.",
});

/**
 * Opciones de puesto de un formulario: TODOS los ACTIVOS, en una petición
 * (`limit=all`, EC-1147), y en paralelo el guardado por `?ids=` aunque ya esté
 * inactivo.
 */
export const useActivePositionOptions = (currentId: number | null | undefined) => {
  const active = useGuardedQuery(
    {
      queryKey: allPositionsSelectorQueryKey(ACTIVE_POSITIONS),
      queryFn: () => getAllPositionSelector(ACTIVE_POSITIONS),
      retry: retryUnlessClientError,
    },
    { toastId: "position-options-refetch-error" },
  );
  const savedIds = typeof currentId === "number" && currentId > 0 ? [currentId] : [];
  const saved = positionSelector.useByIds(savedIds);

  const activePositions = active.data?.results ?? [];
  const positionById = new Map<number, PositionSelectorItem>(saved.itemsById);
  for (const position of activePositions) positionById.set(position.id, position);

  return {
    activePositions,
    positionById,
    ...mergeSelectorOptionsState(
      active,
      saved,
      savedIds.length > 0,
      savedIds.some((id) => !activePositions.some((position) => position.id === id)),
    ),
  };
};
