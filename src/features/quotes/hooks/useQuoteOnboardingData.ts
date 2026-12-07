import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import {
  getQuoteOnboardingContext,
  getQuoteOnboardingProductsByIds,
  searchQuoteOnboardingProducts,
} from "../services/actions";
import { normalizeOnboardingProductIds } from "../utils/onboardingProductIds";

/**
 * Llaves del onboarding de cotización (EC-1045). Todas cuelgan de
 * `["quote-onboarding"]`, así que invalidar ese prefijo (p. ej. al dar de alta
 * un cliente, `useCreateCustomer`) las cubre a las tres.
 */
export const quoteOnboardingKeys = {
  all: ["quote-onboarding"] as const,
  context: () => [...quoteOnboardingKeys.all, "context"] as const,
  productsByIds: (ids: readonly number[]) =>
    [...quoteOnboardingKeys.all, "products-by-ids", ids] as const,
  productSearch: (q: string) => [...quoteOnboardingKeys.all, "product-search", q] as const,
};

/**
 * Vendedor, catálogos, clientes y matriz, SIN productos. Lo comparten el alta,
 * la edición, Mesa de Control, "Cotizar" de oportunidad y "Enviar a revisión":
 * cualquiera de ellos lo encuentra en caché si otro ya lo pidió.
 */
export const getQuoteOnboardingContextQueryOptions = () =>
  queryOptions({
    queryKey: quoteOnboardingKeys.context(),
    queryFn: getQuoteOnboardingContext,
  });

/** Productos por id (ordenados y sin repetir: forman la llave). */
export const getQuoteOnboardingProductsByIdsQueryOptions = (ids: readonly number[]) => {
  const normalized = normalizeOnboardingProductIds(ids);
  return queryOptions({
    queryKey: quoteOnboardingKeys.productsByIds(normalized),
    // Con `[]` el servicio no hace petición: regresa `[]`.
    queryFn: () => getQuoteOnboardingProductsByIds(normalized),
    retry: retryUnlessClientError,
  });
};

export const useQuoteOnboardingContext = () => {
  const { data, isLoading, isFetching, isInitialError, refetch } = useGuardedQuery(
    getQuoteOnboardingContextQueryOptions(),
    {
      toastId: "quote-onboarding-context-refetch-error",
      errorMessage: "No se pudieron actualizar los clientes y catálogos de la cotización.",
    },
  );
  return { data, isLoading, isFetching, isInitialError, refetch };
};

/**
 * Productos de las partidas de un documento ya guardado. `ids` es `undefined`
 * mientras el documento no llega: la consulta espera, y `isLoading` sigue en
 * `true` para que el formulario no se hidrate sin ellos.
 *
 * `keepPreviousData`: si el documento se relee y sus partidas traen otros
 * productos, la llave cambia; los productos anteriores siguen a la vista hasta
 * que llegan los nuevos, en vez de volver a "Cargando formulario" a media edición.
 */
export const useQuoteOnboardingProductsByIds = (ids: readonly number[] | undefined) => {
  const { data, isLoading, isFetching, isInitialError, refetch } = useGuardedQuery(
    {
      ...getQuoteOnboardingProductsByIdsQueryOptions(ids ?? []),
      enabled: ids !== undefined,
      placeholderData: keepPreviousData,
    },
    {
      toastId: "quote-onboarding-products-by-ids-refetch-error",
      errorMessage: "No se pudieron actualizar los productos de las partidas.",
    },
  );
  return {
    data,
    isLoading: ids === undefined || isLoading,
    isFetching,
    isInitialError,
    refetch,
  };
};

/**
 * Búsqueda del selector de productos. `q` DEBE llegar ya debounced: cada valor
 * es una petición. `keepPreviousData` conserva los resultados anteriores
 * mientras llegan los nuevos (`isPlaceholderData`), sin parpadeo; un 4xx (texto
 * con un byte nulo) no se reintenta.
 */
export const useQuoteOnboardingProductSearch = (q: string, enabled = true) => {
  const { data, hasLoaded, isInitialError, error, isFetching, isPlaceholderData, refetch } =
    useGuardedQuery(
      {
        queryKey: quoteOnboardingKeys.productSearch(q),
        queryFn: ({ signal }) => searchQuoteOnboardingProducts(q, signal),
        placeholderData: keepPreviousData,
        retry: retryUnlessClientError,
        enabled,
      },
      {
        toastId: "quote-onboarding-product-search-refetch-error",
        errorMessage: "No se pudo actualizar la búsqueda de productos. Mostrando los resultados anteriores.",
      },
    );
  return {
    products: data?.productos ?? [],
    isTruncated: data?.productos_truncado ?? false,
    hasLoaded,
    isInitialError,
    /** Solo con `isInitialError`; ver `quoteProductSearchRejection`. */
    error,
    isFetching,
    isPlaceholderData,
    refetch,
  };
};
