import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { createOnboardingPedidoSelector } from "@/src/hooks/createOnboardingPedidoSelector";
import { getEmbroideryOnboardingPedido, getEmbroideryPedidoSelector } from "../services/actions";
import type { EmbroideryOnboardingPedidoData } from "../interfaces/embroidery.interface";

/**
 * Prefijo de TODAS las consultas del alta de OB: el selector de pedidos y el
 * pedido del Paso 2. Exportado porque "Programar pedido", "Retener/Liberar"
 * (feature `orders`) y la cancelación de una OB lo invalidan: cambian qué
 * pedidos se pueden elegir y su saldo.
 */
export const embroideryOnboardingQueryKey = ["embroidery-onboarding"] as const;

/**
 * Selector de pedidos del Paso 1 (`onboarding/pedidos/`, EC-1096): búsqueda en
 * el servidor, conteo y el pedido elegido por `ids`. Cuelga del prefijo del
 * onboarding.
 */
export const embroideryPedidoSelector = createOnboardingPedidoSelector({
  prefix: embroideryOnboardingQueryKey,
  fetcher: getEmbroideryPedidoSelector,
  toastPrefix: "embroidery-onboarding",
});

/**
 * Ventana durante la cual la respuesta del pedido se considera fresca.
 *
 * NO es 0 con `refetchOnMount: "always"`: con esta ventana, volver al Paso 2
 * enseguida reusa la respuesta recién traída, y cualquier estancia normal en el
 * Paso 1 (elegir pedido y observaciones lleva más que esto) sí recarga saldos
 * frescos al entrar al Paso 2. Los cinco segundos no relajan la garantía real:
 * el backend revalida el cupo en el POST y el 400 de exceso recarga.
 */
const EMBROIDERY_ONBOARDING_STALE_TIME = 5_000;

/**
 * El pedido elegido con sus `detalles` por talla, para el Paso 2
 * (`?pedido=&vista=detalle`, EC-1097). Llave
 * `["embroidery-onboarding", "pedido", id]`.
 *
 * `pedidos` trae ese pedido o viene VACÍO: el backend lo excluye si ya no es
 * elegible (otro usuario pudo cubrirlo, retenerlo o desprogramarlo mientras el
 * formulario estaba abierto). El Paso 2 lo trata como "sin pendiente".
 *
 * DESVIACIÓN DELIBERADA del `staleTime` global (15 min): `cantidad_asignada`/
 * `cantidad_pendiente` las reduce cualquier otra OB del mismo pedido. Se acota
 * a `EMBROIDERY_ONBOARDING_STALE_TIME` con un `gcTime` corto.
 *
 * Pasa por `useGuardedQuery`: `isInitialError` distingue una carga inicial fallida (mostrar el panel de error)
 * de un refetch fallido con datos en caché, que debe CONSERVAR lo que ya está
 * en pantalla y avisar por toast. Importa especialmente aquí: el 400 de exceso
 * dispara un refetch con el usuario a media captura (ver
 * `useEmbroideryStep2Form`), y sin esta distinción un fallo de red en ese
 * refetch borraría las cantidades capturadas.
 */
export const useEmbroideryOnboardingPedido = (pedidoId: number) => {
  const query = useGuardedQuery<EmbroideryOnboardingPedidoData>(
    {
      queryKey: [...embroideryOnboardingQueryKey, "pedido", pedidoId],
      queryFn: () => getEmbroideryOnboardingPedido(pedidoId),
      enabled: pedidoId > 0,
      staleTime: EMBROIDERY_ONBOARDING_STALE_TIME,
      gcTime: 30_000,
    },
    {
      toastId: "embroidery-onboarding-refetch-error",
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
