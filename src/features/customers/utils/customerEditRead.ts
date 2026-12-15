import { readFailedAfterMount } from "@/src/utils/documentSelection";

/**
 * Estado de la lectura con que se abre la edición de un cliente (EC-1118). El
 * formulario solo se siembra en `ready`: con una respuesta de ESTA apertura,
 * nunca con la fila del listado (`placeholderData`) ni con un detalle en caché
 * cuya relectura falló, porque esa base decide qué campos viajan en el PATCH.
 */
export type CustomerEditReadState = "loading" | "ready" | "failed" | "not-found";

export interface CustomerEditReadInput {
  hasData: boolean;
  isPlaceholderData: boolean;
  isFetchedAfterMount: boolean;
  isInitialError: boolean;
  isNotFound: boolean;
  dataUpdatedAt: number;
  errorUpdatedAt: number;
}

export const customerEditReadState = ({
  hasData,
  isPlaceholderData,
  isFetchedAfterMount,
  isInitialError,
  isNotFound,
  dataUpdatedAt,
  errorUpdatedAt,
}: CustomerEditReadInput): CustomerEditReadState => {
  if (isNotFound) return "not-found";
  if (isInitialError || readFailedAfterMount({ isFetchedAfterMount, dataUpdatedAt, errorUpdatedAt })) {
    return "failed";
  }
  if (!hasData || isPlaceholderData || !isFetchedAfterMount) return "loading";
  return "ready";
};
