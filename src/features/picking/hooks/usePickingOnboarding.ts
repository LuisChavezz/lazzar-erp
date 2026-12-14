import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { defaultQueryRetry } from "@/src/utils/defaultQueryRetry";
import { SURTIDO_PEDIDOS_KEY } from "@/src/features/order-fulfillment/constants/surtidoPedidosTable";
import { createOnboardingPedidoSelector } from "@/src/hooks/createOnboardingPedidoSelector";
import {
  getPickingOnboardingCatalog,
  getPickingOnboardingDetail,
  getPickingPedidoSelector,
  type PickingOnboardingDetailParams,
} from "../services/actions";
import type {
  PickingOnboardingCatalogData,
  PickingOnboardingDetailData,
} from "../interfaces/picking-onboarding.interface";
import { parsePickingError } from "../utils/parsePickingError";

/**
 * Prefijo de lo que el Paso 1 pide SIN pedido: los catálogos
 * (`?vista=catalogos`) y el selector de pedidos (`onboarding/pedidos/`). Las
 * llamadas por pedido cuelgan del mismo prefijo `["picking-onboarding"]` con el
 * pedido en segundo lugar, así que este prefijo nunca las toca.
 */
export const PICKING_ONBOARDING_LIST_KEY = ["picking-onboarding", null] as const;

/**
 * Selector de pedidos por surtir del Paso 1 (`onboarding/pedidos/`, EC-1096):
 * búsqueda en el servidor, conteo y el pedido elegido por `ids`. Cuelga de
 * `PICKING_ONBOARDING_LIST_KEY`, así que lo que relee los pedidos por surtir
 * (`invalidateScheduledPedidos`, un rechazo del pedido) también lo relee.
 */
export const pickingPedidoSelector = createOnboardingPedidoSelector({
  prefix: PICKING_ONBOARDING_LIST_KEY,
  fetcher: getPickingPedidoSelector,
  toastPrefix: "picking-onboarding",
});

/**
 * Releer los pedidos por surtir tras algo que cambia qué pedidos están
 * programados, sus programaciones o lo que les falta: el catálogo del Paso 1
 * de Nuevo Surtido (onboarding de picking) y Pedidos de Almacén, cuyas dos
 * pestañas, contadores y filtros viven bajo `["surtido-pedidos"]` (EC-993; el
 * avance de surtido también). Por prefijo: solo vuelve a pedir lo montado.
 */
export const invalidateScheduledPedidos = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: PICKING_ONBOARDING_LIST_KEY }),
    queryClient.invalidateQueries({ queryKey: SURTIDO_PEDIDOS_KEY }),
  ]);

/**
 * Sin reintento solo ante un rechazo DEFINITIVO del backend (400/403/404: el
 * pedido dejó de estar programado, no es accesible o no existe). Un 408/429 u
 * otro fallo pasajero conserva el `retry` global de `Provider.tsx`
 * (`defaultQueryRetry`, que no reintenta un timeout).
 */
export const retryUnlessDefinitiveRejection = (failureCount: number, error: unknown) => {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status === 400 || status === 403 || status === 404) return false;
  return defaultQueryRetry(failureCount, error);
};

/** Claves con que el onboarding rechaza un parámetro (400, EC-987). */
const REJECTED_PARAMS = ["pedido", "almacen_origen", "almacen_destino"] as const;
export type PickingOnboardingRejectedParam = (typeof REJECTED_PARAMS)[number];

/**
 * Rechazo DEFINITIVO del onboarding: un 400 con la clave del parámetro que no
 * sirve (`{"almacen_origen": "Almacén no encontrado o sin acceso."}`, que llega
 * como STRING, no como lista) o el 403 sin `C-WMS-PICKING`. `null` si el error
 * es de otro tipo (red, 5xx): ese sí se reintenta y conserva lo cargado.
 */
export const pickingOnboardingRejection = (
  error: unknown,
): { param: PickingOnboardingRejectedParam | null; message: string } | null => {
  if (!isAxiosError(error)) return null;
  const status = error.response?.status;
  const data: unknown = error.response?.data;
  const record =
    data && typeof data === "object" && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {};
  if (status === 403) {
    return {
      param: null,
      message:
        firstDrfMessage(record.detail) ?? "No tienes permiso para registrar surtidos (C-WMS-PICKING).",
    };
  }
  if (status !== 400) return null;
  for (const param of REJECTED_PARAMS) {
    const message = firstDrfMessage(record[param]);
    if (message) return { param, message };
  }
  return null;
};

/**
 * Mensaje para un error de carga del onboarding: el del backend si es un
 * rechazo (400 de un parámetro o 403), si no `undefined` y el componente pone
 * su texto genérico de conexión.
 */
export const pickingOnboardingErrorMessage = (error: unknown): string | undefined =>
  pickingOnboardingRejection(error)?.message;

/**
 * Regla ÚNICA para un rechazo del backend al PEDIDO (clave `pedido`: ya no
 * está programado, cancelado, ajeno, "no encontrado o sin acceso"): ese pedido
 * ya no debe ofrecerse, así que se invalida el catálogo del Paso 1 para que al
 * "Regresar" llegue sin él. Un almacén rechazado (`almacen_origen` /
 * `almacen_destino`: inactivo o sin acceso) también invalida el catálogo, que
 * solo ofrece almacenes `ACTIVO`. Se llama donde ocurre el error —el `onError`
 * del alta y el `queryFn` del onboarding por pedido—. Devuelve el mensaje del
 * backend al pedido, o `undefined` si el error no es de ese tipo.
 */
export const invalidateIfPedidoRejected = (
  queryClient: QueryClient,
  error: unknown,
): string | undefined => {
  const message = parsePickingError(error).fieldErrors.pedido;
  if (message) {
    void invalidateScheduledPedidos(queryClient);
    return message;
  }
  const param = pickingOnboardingRejection(error)?.param;
  if (param === "almacen_origen" || param === "almacen_destino") {
    void queryClient.invalidateQueries({ queryKey: PICKING_ONBOARDING_LIST_KEY });
  }
  return undefined;
};

/**
 * Catálogos del Paso 1 de Nuevo surtido (`?vista=catalogos`, EC-1097):
 * operadores y almacenes de origen y destino, con sus banderas `*_truncado`
 * (EC-987). Los pedidos se eligen aparte (`pickingPedidoSelector`).
 *
 * Se relee al abrir Nuevo surtido si tiene más de 10 s: sale al instante de la
 * caché y se actualiza sola, sin repetir la petición en aperturas seguidas.
 * Una relectura fallida conserva lo cargado y avisa por toast.
 *
 * Un 400/403/404 no se reintenta (`retryUnlessDefinitiveRejection`). Un 403
 * (sin `C-WMS-PICKING`) llega como error inicial con su `detail`
 * (`pickingOnboardingErrorMessage`).
 */
export const usePickingOnboardingCatalog = () => {
  const query = useGuardedQuery<PickingOnboardingCatalogData>(
    {
      queryKey: [...PICKING_ONBOARDING_LIST_KEY, "catalogos"],
      queryFn: getPickingOnboardingCatalog,
      retry: retryUnlessDefinitiveRejection,
      staleTime: 10_000,
      refetchOnMount: true,
    },
    { toastId: "picking-onboarding-catalog-refetch-error" },
  );

  return {
    data: query.data,
    isLoading: query.isLoading,
    isInitialError: query.isInitialError,
    error: query.error,
    isFetching: query.isFetching,
  };
};

const isDefinitiveRejection = (error: unknown) => pickingOnboardingRejection(error) !== null;

/**
 * Lo del pedido elegido, sin catálogos (`?vista=detalle`, EC-987). Dos usos:
 *
 * - **Paso 2** (con `almacenOrigen`): el pendiente real por talla y las
 *   existencias del ORIGEN elegido. DESVIACIÓN DELIBERADA de los defaults de
 *   caché del proyecto (staleTime 15min), que sigue justificada sin los
 *   catálogos: el pendiente por talla y la existencia del almacén cambian con
 *   cada surtido o movimiento de cualquier usuario entre que se carga el
 *   formulario y se envía. Por eso `staleTime: 0` + `refetchOnMount:
 *   "always"` (cada entrada al Paso 2 relee) y un `gcTime` corto. Ante los
 *   errores de "ya no hay pendiente"/"excede lo pendiente" el Paso 2 dispara
 *   además un `refetch()` manual (ver `usePickingStep2Form`). Lo que cambió con
 *   EC-987 es el costo: la respuesta ya no trae los catálogos, así que la
 *   relectura es barata.
 * - **Sugerencia de origen del Paso 1** (`almacenOrigen: null`): el backend
 *   responde en `almacen_origen` el origen que sugiere para ese pedido y
 *   destino. Esa sugerencia solo depende del catálogo de almacenes, así que se
 *   da por buena 10 s como el catálogo.
 *
 * Origen y destino forman parte de la llave: cambian las existencias por talla
 * y los nombres de la respuesta, así que dos combinaciones no pueden compartir
 * caché.
 *
 * Una relectura fallida (red, 5xx) CONSERVA lo cargado —y con ello la captura
 * del Paso 2— y avisa por toast (`useGuardedQuery`). Un rechazo del backend
 * (400 de `pedido`/`almacen_origen`/`almacen_destino`, o el 403 sin
 * `C-WMS-PICKING`) es definitivo: no se reintenta, no conserva datos y se
 * expone en `rejection` con el mensaje del backend. Un pedido o almacén
 * rechazado invalida además el catálogo del Paso 1 (`invalidateIfPedidoRejected`).
 */
export const usePickingOnboardingDetail = (
  { pedido, almacenOrigen, almacenDestino, programacionDestino }: PickingOnboardingDetailParams,
  {
    enabled = true,
    silent = false,
  }: {
    enabled?: boolean;
    /** Sin toast de refetch fallido (p. ej. durante la recarga tras datos viejos). */
    silent?: boolean;
  } = {},
) => {
  const normalizedPedido = pedido > 0 ? pedido : null;
  const normalizedOrigen = almacenOrigen && almacenOrigen > 0 ? almacenOrigen : null;
  const normalizedDestino = almacenDestino && almacenDestino > 0 ? almacenDestino : null;
  const normalizedServicio = programacionDestino || null;
  const isSuggestion = normalizedOrigen === null;
  const queryClient = useQueryClient();
  const queryKey = [
    "picking-onboarding",
    normalizedPedido,
    normalizedOrigen,
    normalizedDestino,
    normalizedServicio,
  ] as const;

  const query = useGuardedQuery<PickingOnboardingDetailData>(
    {
      queryKey,
      queryFn: async () => {
        try {
          return await getPickingOnboardingDetail({
            pedido: normalizedPedido ?? 0,
            almacenOrigen: normalizedOrigen,
            almacenDestino: normalizedDestino,
            programacionDestino: normalizedServicio,
          });
        } catch (error) {
          invalidateIfPedidoRejected(queryClient, error);
          throw error;
        }
      },
      enabled: enabled && normalizedPedido !== null,
      retry: retryUnlessDefinitiveRejection,
      ...(isSuggestion
        ? { staleTime: 10_000, gcTime: 30_000 }
        : { staleTime: 0, gcTime: 30_000, refetchOnMount: "always" as const }),
    },
    {
      toastId: isSuggestion
        ? "picking-onboarding-suggestion-refetch-error"
        : "picking-onboarding-detail-refetch-error",
      // La sugerencia es una ayuda: si su relectura falla se queda la anterior
      // sin avisar.
      silent: isSuggestion || silent,
      isDefinitiveError: isDefinitiveRejection,
    },
  );

  // `useGuardedQuery` no expone el error de un rechazo definitivo (`error` es
  // `null`): se lee del estado de la consulta para mostrar el mensaje del
  // backend. La lectura es en render, y el hook ya se vuelve a pintar cuando
  // cambia ese estado.
  const rejection = query.isDefinitiveError
    ? pickingOnboardingRejection(queryClient.getQueryState(queryKey)?.error)
    : null;

  return {
    data: query.data,
    /** Última respuesta exitosa: la recarga tras datos viejos la compara. */
    dataUpdatedAt: query.dataUpdatedAt,
    isLoading: query.isLoading,
    isInitialError: query.isInitialError,
    error: query.error,
    rejection,
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
};
