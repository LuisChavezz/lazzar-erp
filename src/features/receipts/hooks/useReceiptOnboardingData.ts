import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getReceiptOnboargingData } from "../services/actions";
import type {
  ReceiptOnboardingData,
  ReceiptOnboardingParams,
} from "../interfaces/receipt-onboarding.interface";

/**
 * La respuesta del onboarding MÁS los filtros con que se pidió. Con
 * `keepPreviousData` lo pintado puede ser de la búsqueda anterior: la fila que
 * el usuario elige viene de `requestParams`, no de lo que hay en el buscador.
 */
export type ReceiptOnboardingQueryData = ReceiptOnboardingData & {
  requestParams: ReceiptOnboardingParams;
};

/**
 * Llave del onboarding de Nueva Recepción para unos filtros. Todas cuelgan de
 * `["receipt-onboarding-data"]`, el prefijo que invalidan el alta, la
 * cancelación, Calidad, las notificaciones y las OC.
 */
export const receiptOnboardingQueryKey = ({
  q,
  tipoCompra,
  ordenCompraId,
  ordenProduccionId,
}: ReceiptOnboardingParams) =>
  ordenCompraId || ordenProduccionId
    ? (["receipt-onboarding-data", q, tipoCompra ?? "", { ordenCompraId, ordenProduccionId }] as const)
    : (["receipt-onboarding-data", q, tipoCompra ?? ""] as const);

/**
 * Órdenes recibibles del wizard de recepción (`GET /compras/recepciones/onboarding/`).
 *
 * `q` (debounced: cada valor es una petición) busca OC y OP en el servidor y
 * `tipoCompra` acota las OC (EC-987/EC-996). El paso 2 usa los filtros de la
 * consulta de la que salió la orden elegida (`requestParams`, guardados con
 * ella en `ReceiptStepManager`): de ahí lee los catálogos y, tras un 400 por
 * renglón, rearma la orden con lo que esa misma consulta devuelve ahora.
 * `keepPreviousData` conserva la lista pintada mientras llega la siguiente
 * (`isPlaceholderData`).
 *
 * Un 4xx no se reintenta: es el rechazo de un usuario sin empresa
 * (`onboardingRejectionMessage`) y la segunda petición respondería lo mismo.
 */
export const useReceiptOnboardingData = (params: ReceiptOnboardingParams) => {
  const { data, isLoading, isInitialError, error, isPlaceholderData, refetch } =
    useGuardedQuery<ReceiptOnboardingQueryData>(
      {
        queryKey: receiptOnboardingQueryKey(params),
        queryFn: async () => ({ ...(await getReceiptOnboargingData(params)), requestParams: params }),
        retry: retryUnlessClientError,
        placeholderData: keepPreviousData,
      },
      { toastId: "receipt-onboarding-refetch-error" },
    );

  return {
    onboardingData: data,
    params,
    isLoading,
    isInitialError,
    error,
    isPlaceholderData,
    refetch,
  };
};

/**
 * Una sola orden del onboarding (`?orden_compra_id=` / `?orden_produccion_id=`):
 * la del encuadre RFID con que se abre Nueva Recepción (EC-985). Misma llave y
 * forma que `useReceiptOnboardingData` con esos filtros, así que el formulario
 * la lee de caché; sin `keepPreviousData` (nunca muestra otra búsqueda).
 * `null` = no se pide.
 */
export const useReceiptOnboardingOrder = (params: ReceiptOnboardingParams | null) =>
  useGuardedQuery<ReceiptOnboardingQueryData>(
    {
      // Sin orden, una llave propia: la de los filtros vacíos tiene datos en
      // caché (la lista del paso 1) que una consulta apagada devolvería.
      queryKey: params ? receiptOnboardingQueryKey(params) : ["receipt-onboarding-data", "sin-orden"],
      queryFn: async () => ({ ...(await getReceiptOnboargingData(params!)), requestParams: params! }),
      retry: retryUnlessClientError,
      enabled: params !== null,
    },
    { toastId: "receipt-onboarding-order-refetch-error" },
  );
