"use client";

import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { SectionErrorBoundary } from "@/src/components/SectionErrorBoundary";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { markNotified } from "@/src/hooks/useHasLoadedQuery";
import { PEDIDO_DOCUMENTOS_TOAST_ID, type PedidoDocumentosQuery } from "../hooks/usePedidoDocumentos";
import type { PedidoDocumentos } from "../interfaces/pedido-documentos.interface";

interface DocumentosRenderErrorProps
  extends Pick<PedidoDocumentosQuery, "dataUpdatedAt" | "errorUpdatedAt" | "refetch" | "isFetching"> {
  /** Los documentos que está pintando la hoja. */
  docs: PedidoDocumentos;
}

/**
 * Aviso en lugar de los bloques. "Reintentar" solo vuelve a PEDIR los
 * documentos; el remontaje lo decide el efecto, cuando a la hoja le llega una
 * entrega distinta de la que falló, venga de donde venga (el reintento, la
 * relectura al abrir la hoja, una invalidación o una escritura en caché).
 *
 * - `failed` es la entrega con la que falló el render: React monta un aviso
 *   nuevo cada vez que los bloques vuelven a lanzar, con las props de ese
 *   mismo render. Se compara lo que ya llegó por props, no lo que resuelve
 *   `refetch()`, que no espera a que TanStack avise a la página.
 * - `dataUpdatedAt` además de `docs`: una respuesta idéntica conserva la
 *   referencia, pero también merece otro intento (el error pudo no venir de
 *   los datos). Una petición cancelada restaura los dos y no remonta nada.
 */
function DocumentosRenderError({
  docs,
  dataUpdatedAt,
  errorUpdatedAt,
  refetch,
  isFetching,
  reset,
}: DocumentosRenderErrorProps & { reset: () => void }) {
  const [failed] = useState({ docs, dataUpdatedAt });
  const [failedRetries, setFailedRetries] = useState(0);

  useEffect(() => {
    if (docs !== failed.docs || dataUpdatedAt !== failed.dataUpdatedAt) reset();
  }, [docs, dataUpdatedAt, failed, reset]);

  // El toast de la consulta dice "Mostrando datos anteriores", y aquí no se
  // muestran: el fallo queda como ya avisado. De layout para correr antes que
  // el efecto de `useHasLoadedQuery`, que es quien lanza el toast.
  useLayoutEffect(() => {
    if (errorUpdatedAt > 0) markNotified(PEDIDO_DOCUMENTOS_TOAST_ID, errorUpdatedAt);
  }, [errorUpdatedAt]);

  const retry = async () => {
    const result = await refetch();
    // Un reintento cancelado restaura el estado anterior, que puede ser el
    // error de otro intento: solo cuenta un fallo nuevo.
    if (result.isError && result.errorUpdatedAt !== errorUpdatedAt) setFailedRetries((count) => count + 1);
  };

  // El conteo cambia el texto en cada fallo seguido: sin él, el segundo
  // dejaría el aviso idéntico.
  const retryMessage =
    failedRetries > 1
      ? `No se pudieron volver a cargar los documentos (${failedRetries} intentos). Intenta de nuevo.`
      : "No se pudieron volver a cargar los documentos. Intenta de nuevo.";

  return (
    <SectionErrorNotice
      title="No se pudieron mostrar los documentos"
      message={
        failedRetries > 0 ? retryMessage : "Ocurrió un error al mostrarlos. El resto del pedido sigue disponible."
      }
      onRetry={() => void retry()}
      isRetrying={isFetching}
    />
  );
}

/**
 * Límite de error de la hoja "Documentos" (EC-1001): si su render lanza, pinta
 * un aviso en lugar de los bloques, y el encabezado del pedido y las demás
 * hojas siguen disponibles (sin él, el error llega a `(Main)/error.tsx`, que
 * reemplaza la página).
 */
export function OrderDocumentsErrorBoundary({
  children,
  ...query
}: DocumentosRenderErrorProps & { children: ReactNode }) {
  return (
    <SectionErrorBoundary fallback={(reset) => <DocumentosRenderError {...query} reset={reset} />}>
      {children}
    </SectionErrorBoundary>
  );
}
