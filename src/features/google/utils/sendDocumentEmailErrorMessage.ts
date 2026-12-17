import { isAxiosError } from "axios";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { drfToastMessage } from "@/src/utils/toastDrfError";

/**
 * Texto del toast de error al enviar el correo de un documento (factura,
 * cotización u orden de compra). Mismo orden en los tres hooks
 * (`useSendInvoiceEmail`, `useGoogleSendEmail`, `useSendPurchaseOrderEmail`):
 *
 * 1. Respuesta del backend con `error` de texto no vacío: los errores de Gmail
 *    (`{"ok": false, "error": "..."}`, también en el 502 de una caída de Google)
 *    y el de la cuenta sin conectar (`reconnect_required`). El texto lo da
 *    `extractErrorMessage`; aquí solo se mira si hay uno para elegir la rama
 *    (uno en blanco no cuenta y sigue a la regla de DRF).
 * 2. Cualquier otra respuesta: `drfToastMessage`, que lee el `detail` del 403
 *    (sin el permiso del documento) y del 404 (documento fuera del alcance) de
 *    nucleo-erp#1915, el 400 por campo y los fallos de red o tiempo agotado.
 * 3. Un error propio del hook (no de axios): su mensaje vía
 *    `extractErrorMessage` ("La factura cambió…", estatus que no permite
 *    enviar, PDF de más de 25 MB…).
 */
export const sendDocumentEmailErrorMessage = (error: unknown, fallback: string): string => {
  if (isAxiosError(error)) {
    const data: unknown = error.response?.data;
    const gmailError =
      data && typeof data === "object" && !Array.isArray(data)
        ? (data as Record<string, unknown>).error
        : undefined;
    const hasGmailError = typeof gmailError === "string" && gmailError.trim() !== "";
    return hasGmailError ? extractErrorMessage(error, fallback) : drfToastMessage(error, fallback);
  }
  return extractErrorMessage(error, fallback);
};
