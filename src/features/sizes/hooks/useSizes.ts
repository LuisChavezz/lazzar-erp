import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getSizes } from "../services/actions";
import { Size } from "../interfaces/size.interface";

/**
 * No expone el `isError` crudo: `isInitialError` solo es `true` si la consulta
 * NUNCA cargó; un refetch fallido con datos en caché conserva lo cargado y
 * avisa por toast (`useGuardedQuery`). `error` sigue la misma regla. Mismo
 * contrato que `useProductCategories`.
 */
/**
 * Catálogo global y chico (~65 tallas) que casi no cambia y que varias vistas
 * usan para ORDENAR tallas (`sizeOrder.ts`): se guarda 1 h (fresco y en caché)
 * para no repetir la petición en cada pantalla. Altas, ediciones y bajas lo
 * invalidan (`useCreateSize`, `useUpdateSize`, `useDeleteSize`).
 */
const SIZES_CACHE_MS = 60 * 60 * 1000;

export const useSizes = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } = useGuardedQuery<Size[]>(
    {
      queryKey: ["sizes"],
      queryFn: getSizes,
      staleTime: SIZES_CACHE_MS,
      gcTime: SIZES_CACHE_MS,
    },
    { toastId: "sizes-refetch-error" },
  );

  const sizes = data ?? [];

  return {
    sizes,
    hasLoaded,
    isLoading,
    isFetching,
    isInitialError,
    error,
    refetch,
  };
};
