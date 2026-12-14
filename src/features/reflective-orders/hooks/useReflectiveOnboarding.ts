import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { createOnboardingPedidoSelector } from "@/src/hooks/createOnboardingPedidoSelector";
import {
  getReflectiveOnboardingCatalog,
  getReflectiveOnboardingPedido,
  getReflectivePedidoSelector,
} from "../services/actions";
import type {
  ReflectiveOnboardingCatalogData,
  ReflectiveOnboardingPedidoData,
} from "../interfaces/reflective-order.interface";

/**
 * Prefijo de TODAS las consultas del alta de OR: catálogos, selector de
 * pedidos y el pedido del Paso 2. Exportado porque "Programar pedido",
 * "Retener/Liberar" (feature `orders`) y la cancelación de una OR lo
 * invalidan: cambian qué pedidos se pueden elegir y su saldo.
 */
export const reflectiveOnboardingQueryKey = ["reflective-onboarding"] as const;

/**
 * Selector de pedidos del Paso 1 (`onboarding/pedidos/`, EC-1096): búsqueda en
 * el servidor, conteo y el pedido elegido por `ids`.
 */
export const reflectivePedidoSelector = createOnboardingPedidoSelector({
  prefix: reflectiveOnboardingQueryKey,
  fetcher: getReflectivePedidoSelector,
  toastPrefix: "reflective-onboarding",
});

/**
 * Ventana durante la cual una respuesta del onboarding se considera fresca.
 *
 * NO es 0 con `refetchOnMount: "always"`: con esta ventana, volver al Paso 2
 * enseguida reusa la respuesta recién traída, y cualquier estancia normal en
 * el Paso 1 sí recarga saldos frescos al entrar al Paso 2. Los cinco segundos
 * no relajan la garantía real: el backend revalida el cupo en el POST y el 400
 * de exceso recarga. Mismo número y criterio que `useEmbroideryOnboardingPedido`.
 */
const REFLECTIVE_ONBOARDING_STALE_TIME = 5_000;

/**
 * Catálogos del Paso 1 (`?vista=catalogos`, EC-1097): solo el folio sugerido,
 * APROXIMADO (ver `ReflectiveOnboardingCatalogData`). Es una ayuda: si su
 * relectura falla se conserva el anterior sin avisar, y si nunca carga el paso
 * sigue sin él.
 */
export const useReflectiveOnboardingCatalog = () => {
  const query = useGuardedQuery<ReflectiveOnboardingCatalogData>(
    {
      queryKey: [...reflectiveOnboardingQueryKey, "catalogos"],
      queryFn: getReflectiveOnboardingCatalog,
      staleTime: REFLECTIVE_ONBOARDING_STALE_TIME,
      gcTime: 30_000,
    },
    { toastId: "reflective-onboarding-catalog-refetch-error", silent: true },
  );
  return { folioPreview: query.data?.preview?.folio_or_sugerido ?? null };
};

/**
 * El pedido elegido con sus `detalles` por talla, para el Paso 2
 * (`?pedido=&vista=detalle`, EC-1097). Llave
 * `["reflective-onboarding", "pedido", id]`.
 *
 * `pedidos` trae ese pedido o viene VACÍO: el backend lo excluye si ya no es
 * elegible (otro usuario pudo cubrirlo, retenerlo o desprogramarlo mientras el
 * formulario estaba abierto). El Paso 2 lo trata como "sin pendiente".
 *
 * DESVIACIÓN DELIBERADA del `staleTime` global (15 min): cada talla trae
 * `cantidad_asignada`/`cantidad_pendiente`, que cualquier otra OR del mismo
 * pedido reduce.
 *
 * `hasLoaded` distingue una carga inicial fallida (mostrar el panel de error) de
 * un refetch fallido con datos en caché, que debe CONSERVAR lo que ya está en
 * pantalla y avisar por toast. Importa especialmente aquí: el 400 de exceso
 * dispara un refetch con el usuario a media captura (ver
 * `useReflectiveStep2Form`), y sin esta distinción un fallo de red en ese
 * refetch borraría las cantidades capturadas.
 */
export const useReflectiveOnboardingPedido = (pedidoId: number) => {
  const query = useGuardedQuery<ReflectiveOnboardingPedidoData>(
    {
      queryKey: [...reflectiveOnboardingQueryKey, "pedido", pedidoId],
      queryFn: () => getReflectiveOnboardingPedido(pedidoId),
      enabled: pedidoId > 0,
      staleTime: REFLECTIVE_ONBOARDING_STALE_TIME,
      gcTime: 30_000,
    },
    {
      toastId: "reflective-onboarding-refetch-error",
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
