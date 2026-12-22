import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { STOCK_ITEMS_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { getStockItems } from "@/src/features/stock/services/actions";

/** `idle`: sin variante que revisar. `unknown`: no se pudo consultar. */
export type VariantStockStatus = "idle" | "loading" | "in-stock" | "out-of-stock" | "unknown";

/**
 * ¿Hay existencia de esta variante en los almacenes que el usuario puede ver?
 * Una petición por variante, bajo el prefijo que ya releen los movimientos de
 * inventario. No dice nada de una sucursal concreta: suma todas las visibles.
 */
export const useVariantStock = (variantId: number | null): VariantStockStatus => {
  // `getStockItems` sin variante pediría TODAS las existencias: solo con un id real.
  const id = variantId !== null && variantId > 0 ? variantId : null;
  const { data, isInitialError } = useGuardedQuery(
    {
      queryKey: [...STOCK_ITEMS_QUERY_KEY, "variant", id],
      queryFn: () => getStockItems({ producto_variante_id: id! }),
      enabled: id !== null,
      staleTime: 60_000,
      select: (items) => items.reduce((sum, item) => sum + Number(item.cantidad), 0) > 0,
    },
    // Es un aviso de apoyo: un refetch fallido no interrumpe la captura.
    { toastId: "variant-stock-refetch-error", silent: true },
  );

  if (id === null) return "idle";
  if (data !== undefined) return data ? "in-stock" : "out-of-stock";
  return isInitialError ? "unknown" : "loading";
};
