import { extractErrorMessage } from "@/src/utils/extractErrorMessage";

/** Texto en línea del selector cuando la galería no cargó y el error no trae uno propio. */
export const GALLERY_INLINE_ERROR_FALLBACK = "No se pudo conectar al servidor.";

/** Texto del toast de `StepEmbroidery` cuando la galería no cargó y el error no trae uno propio. */
export const GALLERY_TOAST_ERROR_FALLBACK = "No se pudieron cargar las imágenes del servidor.";

/**
 * Mensaje del fallo de la galería (EC-1104): el del error cuando lo trae (el de
 * tiempo agotado, o el `{ error }` del Route Handler) y, si no, `fallback`.
 */
export const embroideryGalleryErrorMessage = (error: unknown, fallback: string): string =>
  error ? extractErrorMessage(error, fallback) : fallback;
