import type { GoogleEmailPayload } from "../interfaces/google.interface";
import { DEFAULT_REQUEST_TIMEOUT_MS } from "@/src/constants/httpTimeouts";
import { isRequestTimeoutError } from "@/src/utils/requestTimeout";

/** Resultado común de los hooks `useSend*Email`/`useGoogleSendEmail`. */
export type SendEmailResult = { recipient: string; subject: string };

/**
 * Envía `body` al API Route Next.js indicado para que renderice el correo con
 * react-email en Node.js (sin llamadas al backend externo) y devuelve el
 * payload ya renderizado. Compartido por `usePrepareInvoiceEmail`,
 * `usePreparePurchaseOrderEmail` y `usePrepareQuoteEmail` (cotizaciones) — solo
 * cambian la URL del Route Handler y la forma del body.
 *
 * Tope de `DEFAULT_REQUEST_TIMEOUT_MS` (EC-1104), que cubre también la lectura
 * del cuerpo: al vencer rechaza con un `DOMException` `TimeoutError`, que
 * `isRequestTimeoutError` reconoce (mensaje de tiempo agotado).
 */
export const renderEmailContent = async <T = GoogleEmailPayload>(
  url: string,
  body: unknown,
): Promise<T> => {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(DEFAULT_REQUEST_TIMEOUT_MS),
  });

  // Un cuerpo ilegible cae al mensaje genérico; un tope vencido a media
  // lectura se propaga como timeout.
  const data = (await res.json().catch((error: unknown) => {
    if (isRequestTimeoutError(error)) throw error;
    return null;
  })) as (T & { error?: string }) | null;

  if (!res.ok || !data) {
    throw new Error(data?.error || "No se pudo renderizar el correo.");
  }

  return data;
};
