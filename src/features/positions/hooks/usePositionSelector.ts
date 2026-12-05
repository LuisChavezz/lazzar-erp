import { createCatalogSelectorHooks } from "@/src/hooks/createCatalogSelectorHooks";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { CATALOG_SELECTOR_MAX_IDS, toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { getSelectorOverflow } from "@/src/utils/fetchAllSelectorPages";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { mergeSelectorOptionsState } from "@/src/utils/selectorOptionsState";
import { getPositionSelector } from "../services/actions";
import type {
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
 * Opciones de puesto de un formulario: los ACTIVOS (una página llena, 500) y,
 * en paralelo, el guardado por `?ids=` aunque ya esté inactivo. `overflow`
 * avisa si hay más puestos activos que los cargados.
 */
export const useActivePositionOptions = (currentId: number | null | undefined) => {
  const params: PositionSelectorParams = { activo: "true", limit: CATALOG_SELECTOR_MAX_IDS };
  const active = useGuardedQuery(
    {
      queryKey: positionSelectorQueryKey(params),
      queryFn: () => getPositionSelector(params),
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
    overflow: getSelectorOverflow(active.data),
    ...mergeSelectorOptionsState(
      active,
      saved,
      savedIds.length > 0,
      savedIds.some((id) => !activePositions.some((position) => position.id === id)),
    ),
  };
};
