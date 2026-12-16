import { detailLoadErrorMessage } from "@/src/utils/detailLoadError";
import { readFailedAfterMount } from "@/src/utils/documentSelection";

/**
 * Opciones de `useCustomer` para la edición: relee al abrir y sin toast de
 * relectura fallida (el diálogo muestra su propio error y ningún dato viejo).
 */
export const CUSTOMER_EDIT_READ = { refetchOnMount: "always", silent: true } as const;

/**
 * Estado de la lectura con que se abre la edición de un cliente (EC-1118). El
 * formulario solo se siembra en `ready`: con una respuesta de ESTA apertura,
 * nunca con la fila del listado (`placeholderData`) ni con un detalle en caché
 * cuya relectura falló, porque esa base decide qué campos viajan en el PATCH.
 */
export type CustomerEditReadState = "loading" | "ready" | "failed" | "not-found";

export interface CustomerEditReadInput {
  /** `useCustomer().isValidId`: con un id inválido la consulta nunca corre. */
  isValidId: boolean;
  hasData: boolean;
  isPlaceholderData: boolean;
  isFetchedAfterMount: boolean;
  isInitialError: boolean;
  isNotFound: boolean;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
}

export const customerEditReadState = ({
  isValidId,
  hasData,
  isPlaceholderData,
  isFetchedAfterMount,
  isInitialError,
  isNotFound,
  dataUpdatedAt,
  errorUpdatedAt,
}: CustomerEditReadInput): CustomerEditReadState => {
  if (!isValidId || isNotFound) return "not-found";
  if (isInitialError || readFailedAfterMount({ isFetchedAfterMount, dataUpdatedAt, errorUpdatedAt })) {
    return "failed";
  }
  if (!hasData || isPlaceholderData || !isFetchedAfterMount) return "loading";
  return "ready";
};

/**
 * Texto del error de lectura de la edición. `useCustomer` solo expone `error`
 * cuando nunca cargó; si falló la RELECTURA de un detalle en caché llega `null`,
 * y entonces se dice que se puede reintentar, como el respaldo reintentable de
 * `detailLoadErrorMessage` (el diálogo ofrece "Reintentar").
 */
export const customerEditErrorMessage = (error: unknown, customerId: number): string =>
  error === null
    ? `No se pudo cargar el cliente #${customerId}. Intenta de nuevo.`
    : detailLoadErrorMessage(error, {
        subject: "el cliente",
        id: customerId,
        forbiddenFallback: "No tienes acceso a este cliente.",
      });
