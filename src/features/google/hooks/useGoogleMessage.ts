"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { googleGetEmailMessageById } from "../services/actions";
import type { GoogleEmailMessageDetail } from "../interfaces/google.interface";

// --- Clave de consulta exportada para prefetch ---

/**
 * Clave canónica de la query de detalle de un mensaje.
 * Exportada para reutilizarla en prefetchQuery desde EmailListItem.
 */
export const googleMessageQueryKey = (messageId: string) =>
  ["google", "email-message", messageId] as const;

// --- Hook ---

/**
 * Hook para obtener el detalle completo de un correo por su ID.
 *
 * Cachea el resultado durante 5 minutos. El caché es compartido con el
 * prefetchQuery que se lanza al hacer hover sobre un ítem de la lista,
 * por lo que abrir un mensaje ya sobrevolado es instantáneo.
 *
 * No expone el `isError` crudo (ver `useGuardedQuery`): un refetch fallido
 * conserva el cuerpo ya pintado y avisa por toast. `isPending` es la primera
 * lectura en curso (`isLoading`), no "sin datos": una respuesta 200 sin `email`
 * deja `detail` en `undefined` y no debe quedarse en el esqueleto de carga.
 * `isInitialError`, que nunca cargó.
 *
 * @param messageId - ID del mensaje de Gmail. La query se deshabilita si es undefined.
 */
export const useGoogleMessage = (messageId: string | undefined) => {
  const { data, isLoading, isFetching, isInitialError } = useGuardedQuery(
    {
      queryKey: googleMessageQueryKey(messageId ?? ""),
      queryFn: () => googleGetEmailMessageById(messageId!),
      enabled: !!messageId,
      staleTime: 5 * 60 * 1000,
      // Extrae el objeto `email` directamente del wrapper de respuesta.
      select: (res) => res.email,
    },
    { toastId: "google-email-message-refetch-error" },
  );

  return {
    detail: data as GoogleEmailMessageDetail | undefined,
    isPending: isLoading,
    isFetching,
    isInitialError,
  };
};
