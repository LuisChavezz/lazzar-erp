"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SectionErrorBoundary } from "@/src/components/SectionErrorBoundary";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import type { PedidoDocumentosQuery } from "../hooks/usePedidoDocumentos";
import type { PedidoDocumentos } from "../interfaces/pedido-documentos.interface";

interface DocumentosRetry {
  /** Los documentos que está pintando la hoja. */
  docs: PedidoDocumentos;
  refetch: PedidoDocumentosQuery["refetch"];
  isFetching: boolean;
}

/**
 * "Reintentar" vuelve a PEDIR los documentos antes de remontar: con los mismos
 * datos lanzaría igual, así que un refetch fallido deja el aviso (y su toast).
 *
 * El remontaje espera a que la respuesta llegue por `docs`: `refetch()` se
 * resuelve sin esperar a que TanStack avise a la página, y remontar en ese
 * momento podría pintar los documentos anteriores. `fetched` es un objeto nuevo
 * en cada intento para remontar también cuando la respuesta es la misma.
 */
function DocumentosRenderError({ docs, refetch, isFetching, reset }: DocumentosRetry & { reset: () => void }) {
  const [fetched, setFetched] = useState<{ docs: PedidoDocumentos } | null>(null);

  useEffect(() => {
    if (fetched?.docs === docs) reset();
  }, [fetched, docs, reset]);

  const retry = async () => {
    const result = await refetch();
    if (result.isSuccess) setFetched({ docs: result.data });
  };

  return (
    <SectionErrorNotice
      title="No se pudieron mostrar los documentos"
      message="Ocurrió un error al mostrarlos. El resto del pedido sigue disponible."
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
export function OrderDocumentsErrorBoundary({ children, ...retry }: DocumentosRetry & { children: ReactNode }) {
  return (
    <SectionErrorBoundary fallback={(reset) => <DocumentosRenderError {...retry} reset={reset} />}>
      {children}
    </SectionErrorBoundary>
  );
}
