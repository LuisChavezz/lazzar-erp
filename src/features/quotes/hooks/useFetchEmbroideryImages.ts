"use client";

/**
 * useFetchEmbroideryImages
 * Query de TanStack Query que obtiene la galería de imágenes disponibles para
 * el vendedor autenticado, a través del Route Handler `/api/embroidery-images`.
 *
 * El `email` ya NO viaja al servidor —el Route Handler lo deriva de la sesión—
 * pero se sigue recibiendo aquí por dos motivos:
 *   - `queryKey`: mantiene la caché separada por usuario.
 *   - `enabled`: espera a que la sesión hidrate antes de disparar la petición.
 *     Sin esa guarda la query saldría antes de existir sesión y el Route
 *     Handler respondería 401.
 */
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import {
  fetchEmbroideryImages,
  type NgrokImagesResponse,
} from "../services/ngrok.actions";

export const embroideryImagesQueryKey = (email: string) =>
  ["embroidery-images", email] as const;

/**
 * No expone el `isError` crudo (ver `useGuardedQuery`): un refetch fallido
 * conserva la galería y avisa con UN toast; el fallo de la carga inicial lo
 * avisa `StepEmbroidery` con su propio toast y lo pinta cada selector en
 * línea, con su "Reintentar".
 */
export const useFetchEmbroideryImages = (email: string | null | undefined) => {
  const { data, hasLoaded, isFetching, isInitialError, error, refetch } = useGuardedQuery<
    NgrokImagesResponse,
    Error
  >(
    {
      queryKey: embroideryImagesQueryKey(email ?? ""),
      queryFn: () => fetchEmbroideryImages(),
      enabled: !!email,
    },
    {
      toastId: "embroidery-images-refetch-error",
      errorMessage: "No se pudieron actualizar las imágenes del servidor. Mostrando las anteriores.",
    },
  );

  // `error` (ya filtrado por `useGuardedQuery`) da el motivo del fallo inicial
  // a sus avisos, p. ej. el de tiempo agotado (EC-1104).
  return { data, hasLoaded, isFetching, isInitialError, error, refetch };
};
