import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getProductVariantsPage } from "@/src/features/product-variants/services/actions";
import { CATALOG_SELECTOR_MAX_IDS } from "@/src/utils/catalogSelectorQuery";

/** Color elegible de un material: su variante y el nombre del color. */
export interface MaterialColorOption {
  id: number;
  label: string;
}

/** Colores de UN material. "Sin colores" (`ready` y vacío) no es ni carga ni error. */
export type MaterialColorsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; options: readonly MaterialColorOption[] };

interface MaterialColorsData {
  materialIds: readonly number[];
  byMaterial: ReadonlyMap<number, MaterialColorOption[]>;
}

/** Tope de `limit` del listado de variantes. */
const PAGE_LIMIT = CATALOG_SELECTOR_MAX_IDS;

/**
 * Variantes activas de los materiales, agrupadas por material. Una sola petición;
 * solo pediría otra página si entre todos pasaran de 500 colores, para no ofrecer
 * una lista incompleta sin decirlo.
 */
export const fetchMaterialColors = async (
  materialIds: readonly number[],
): Promise<MaterialColorsData> => {
  const byMaterial = new Map<number, MaterialColorOption[]>();
  let offset = 0;
  let total = 0;
  do {
    const page = await getProductVariantsPage({
      producto: materialIds.join(","),
      activo: "true",
      limit: PAGE_LIMIT,
      ...(offset > 0 ? { offset } : {}),
    });
    for (const variant of page.results) {
      const options = byMaterial.get(variant.producto) ?? [];
      // La materia prima no lleva talla; si alguna variante la trae, se distingue.
      const label = variant.talla_nombre
        ? `${variant.color_nombre} · ${variant.talla_nombre}`
        : variant.color_nombre;
      options.push({ id: variant.id, label });
      byMaterial.set(variant.producto, options);
    }
    total = page.count;
    offset += PAGE_LIMIT;
  } while (offset < total);
  for (const options of byMaterial.values()) {
    options.sort((a, b) => a.label.localeCompare(b.label, "es"));
  }
  return { materialIds, byMaterial };
};

/**
 * Colores activos de los materiales de un Paso 2, en una sola consulta para todos
 * (`producto-variante/?producto=1,2,3&activo=true`). Cuelga de `["product-variants"]`,
 * que ya invalidan las mutaciones de variantes.
 */
export const useMaterialColors = (materialIds: readonly number[]) => {
  const ids = [...new Set(materialIds)].sort((a, b) => a - b);
  const { data, isInitialError, refetch } = useGuardedQuery(
    {
      queryKey: ["product-variants", "material-colors", ids],
      queryFn: () => fetchMaterialColors(ids),
      enabled: ids.length > 0,
      // Al sumar un material, los demás conservan sus colores mientras llega.
      placeholderData: keepPreviousData,
    },
    { toastId: "material-colors-refetch-error" },
  );

  const colorsOf = (materialId: number): MaterialColorsState => {
    if (data?.materialIds.includes(materialId)) {
      return { status: "ready", options: data.byMaterial.get(materialId) ?? [] };
    }
    return { status: isInitialError ? "error" : "loading" };
  };

  /** Nombre del color de una variante; `null` sin color o si aún no se conoce. */
  const colorLabel = (materialId: number, variantId: number | null): string | null =>
    data?.byMaterial.get(materialId)?.find((option) => option.id === variantId)?.label ?? null;

  return { colorsOf, colorLabel, refetch };
};
