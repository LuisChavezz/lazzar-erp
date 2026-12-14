import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { createOnboardingPedidoSelector } from "@/src/hooks/createOnboardingPedidoSelector";
import {
  getCorteMangaOnboardingCatalog,
  getCorteMangaOnboardingPedido,
  getCorteMangaPedidoSelector,
} from "../services/actions";
import type {
  CorteMangaOnboardingCatalogData,
  CorteMangaOnboardingPedidoData,
} from "../interfaces/corte-manga-order.interface";

/**
 * Prefijo de TODAS las consultas del alta de OCM: catálogos, selector de
 * pedidos y el pedido del Paso 2. Exportado porque "Programar pedido",
 * "Retener/Liberar" (feature `orders`) y la cancelación de una OCM lo
 * invalidan: cambian qué pedidos se pueden elegir y su saldo.
 */
export const corteMangaOnboardingQueryKey = ["corte-manga-onboarding"] as const;

/**
 * Selector de pedidos del Paso 1 (`onboarding/pedidos/`, EC-1096): búsqueda en
 * el servidor, conteo y el pedido elegido por `ids`.
 */
export const corteMangaPedidoSelector = createOnboardingPedidoSelector({
  prefix: corteMangaOnboardingQueryKey,
  fetcher: getCorteMangaPedidoSelector,
  toastPrefix: "corte-manga-onboarding",
});

/**
 * Ventana durante la cual una respuesta del onboarding se considera fresca.
 * Los cinco segundos no relajan la garantía real: el backend revalida en el
 * POST. Mismo número y criterio que `useEmbroideryOnboardingPedido` y
 * `useReflectiveOnboardingPedido`.
 */
const CORTE_MANGA_ONBOARDING_STALE_TIME = 5_000;

/**
 * Catálogos del Paso 1 (`?vista=catalogos`, EC-1097): solo el folio sugerido,
 * APROXIMADO (ver `CorteMangaOnboardingCatalogData`). Es una ayuda: si su
 * relectura falla se conserva el anterior sin avisar, y si nunca carga el paso
 * sigue sin él.
 */
export const useCorteMangaOnboardingCatalog = () => {
  const query = useGuardedQuery<CorteMangaOnboardingCatalogData>(
    {
      queryKey: [...corteMangaOnboardingQueryKey, "catalogos"],
      queryFn: getCorteMangaOnboardingCatalog,
      staleTime: CORTE_MANGA_ONBOARDING_STALE_TIME,
      gcTime: 30_000,
    },
    { toastId: "corte-manga-onboarding-catalog-refetch-error", silent: true },
  );
  return { folioPreview: query.data?.preview?.folio_ocm_sugerido ?? null };
};

/**
 * El pedido elegido con sus `detalles` por talla, para el Paso 2
 * (`?pedido=&vista=detalle`, EC-1097). Llave
 * `["corte-manga-onboarding", "pedido", id]`.
 *
 * `pedidos` trae ese pedido o viene VACÍO: el backend lo excluye si ya no es
 * elegible. El Paso 2 lo trata como "sin pendiente".
 *
 * DESVIACIÓN DELIBERADA del `staleTime` global (15 min): cada talla trae
 * `cantidad_asignada`/`cantidad_pendiente` y el pedido su `programado`, que
 * otra OCM del mismo pedido u otro usuario cambian en cualquier momento.
 *
 * Pasa por `useGuardedQuery`: `isInitialError` distingue una carga inicial fallida (mostrar el panel de error)
 * de un refetch fallido con datos en caché, que debe CONSERVAR el formulario
 * —con lo ya capturado— y avisar por toast.
 */
export const useCorteMangaOnboardingPedido = (pedidoId: number) => {
  const query = useGuardedQuery<CorteMangaOnboardingPedidoData>(
    {
      queryKey: [...corteMangaOnboardingQueryKey, "pedido", pedidoId],
      queryFn: () => getCorteMangaOnboardingPedido(pedidoId),
      enabled: pedidoId > 0,
      staleTime: CORTE_MANGA_ONBOARDING_STALE_TIME,
      gcTime: 30_000,
    },
    {
      toastId: "corte-manga-onboarding-refetch-error",
      errorMessage:
        "No se pudieron actualizar los pendientes del pedido. Mostrando los datos anteriores.",
    },
  );

  return {
    pedidos: query.data?.pedidos ?? [],
    hasLoaded: query.hasLoaded,
    /** Nunca cargó y falló: el Paso 2 muestra el panel de error con "Reintentar". */
    isInitialError: query.isInitialError,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
};
