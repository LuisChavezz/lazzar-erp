"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { googleSendEmail } from "../services/actions";
import type { QuoteById } from "@/src/features/quotes/interfaces/quote.interface";
import { generateQuotePdfBlob } from "@/src/features/quotes/services/pdf/quotePdfBlob";
import { loadQuoteForDocument } from "@/src/features/quotes/utils/loadQuoteForDocument";
import { quoteEmailRenderInputs } from "@/src/features/quotes/utils/quoteEmailRenderInputs";
import { buildGoogleEmailAttachment } from "../utils/googleEmailAttachment.utils";
import { renderEmailContent, type SendEmailResult } from "../utils/emailSend.utils";
import type { GoogleEmailPayload } from "../interfaces/google.interface";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { sendDocumentEmailErrorMessage } from "../utils/sendDocumentEmailErrorMessage";
import { formatEmailRecipients, parseEmailRecipients } from "../utils/emailRecipients";
import { assertEmailSnapshotUnchanged } from "../utils/sendEmailFlow";

export const QUOTE_EMAIL_STALE_MESSAGE =
  "La cotización cambió desde que preparaste el correo, así que no se envió. Vuelve a intentarlo para revisar la versión actual.";

/**
 * Correo de una cotización LISTO para confirmarse (EC-563, ME-07): lo que se
 * va a enviar, tal como se enviará. Se arma ANTES de pedir confirmación para
 * que el diálogo muestre destinatario, asunto y adjunto reales, y el envío
 * usa exactamente este contenido.
 */
export interface PreparedQuoteEmail {
  /** Id de la cotización: también lo lee `selectMutationRecordId` (en curso por fila). */
  id: number;
  /** Foto de la cotización con la que se renderizó el correo y se genera el PDF. */
  quote: QuoteById;
  /**
   * Código ISO de la moneda de `quote`, resuelto UNA vez al preparar: el correo
   * y su PDF adjunto formatean con el mismo. `null` = importes sin símbolo.
   */
  monedaCodigo: string | null;
  /**
   * Direcciones válidas de `correo_facturas`, en el orden capturado. Son las que
   * muestra el diálogo y, unidas, el `to` que se envía.
   */
  recipients: string[];
  /** `null` si no queda ninguna dirección válida: no hay a quién enviar. */
  content: GoogleEmailPayload | null;
  attachmentName: string;
}

// --- Hooks ---

/** Exportadas para que `useQuoteRowActions` observe por cotización lo que está en curso. */
export const prepareQuoteEmailMutationKey = ["google", "prepare-quote-email"] as const;
export const sendQuoteEmailMutationKey = ["google", "send-quote-email"] as const;

/**
 * Paso 1: obtiene la cotización y renderiza el correo, SIN enviarlo.
 *
 * 1. loadQuoteForDocument() — cotización (v1_api GET, cookies + refresh) y
 *    código de su moneda, en paralelo; aborta si el catálogo no carga ✓
 * 2. renderEmailContent() — API Route Next.js, valida sesión y renderiza el
 *    HTML en Node.js ✓
 *
 * Los destinatarios se interpretan UNA vez aquí (`parseEmailRecipients`) y el
 * `to` del correo se reemplaza por esa misma lista, así que se envía
 * exactamente lo que el diálogo muestra. Sin ninguna dirección válida no se
 * llama al Route Handler: el diálogo dice que no hay destinatario y no deja
 * enviar.
 */
export const usePrepareQuoteEmail = () => {
  const queryClient = useQueryClient();

  return useMutation<PreparedQuoteEmail, unknown, number>({
    mutationKey: prepareQuoteEmailMutationKey,
    mutationFn: async (quoteId: number): Promise<PreparedQuoteEmail> => {
      // Si el catálogo de monedas no carga, se aborta: no se prepara ni se envía nada.
      const { quote, monedaCodigo } = await loadQuoteForDocument(queryClient, quoteId);
      const attachmentName = `cotizacion-${quote.id}.pdf`;
      const recipients = parseEmailRecipients(quote.correo_facturas);
      if (recipients.length === 0) {
        return { id: quote.id, quote, monedaCodigo, recipients, content: null, attachmentName };
      }
      const rendered = await renderEmailContent(`/api/quotes/${quote.id}/send-email`, {
        quote,
        moneda_codigo: monedaCodigo,
      });
      const content = { ...rendered, to: formatEmailRecipients(recipients) };
      return { id: quote.id, quote, monedaCodigo, recipients, content, attachmentName };
    },
    onError: (error) => {
      toast.error(extractErrorMessage(error, "No se pudo preparar el correo de la cotizacion."));
    },
  });
};

/**
 * Paso 2, solo tras confirmar: vuelve a leer la cotización y el código de su
 * moneda y, si siguen IGUALES a la foto que se preparó, genera el PDF y envía
 * el correo preparado. Si otro usuario la modificó mientras la confirmación
 * estaba abierta, se aborta sin enviar: nunca sale una versión distinta de la
 * que el usuario confirmó. Se compara lo que se RENDERIZA
 * (`quoteEmailRenderInputs`, con el código de moneda y `correo_facturas`, de
 * donde salen los destinatarios): un cambio que no se ve no aborta.
 *
 * El PDF se genera con el MISMO generador que usa "Descargar PDF"
 * (generateQuotePdfBlob) a partir de la MISMA foto con la que se renderizó el
 * correo, por lo que el adjunto es idéntico al documento descargable.
 */
export const useGoogleSendEmail = () => {
  const queryClient = useQueryClient();

  return useMutation<SendEmailResult, unknown, PreparedQuoteEmail>({
    mutationKey: sendQuoteEmailMutationKey,
    mutationFn: async ({ quote, monedaCodigo, content, attachmentName }): Promise<SendEmailResult> => {
      if (!content) {
        throw new Error("El cliente no tiene correo de facturación registrado.");
      }

      const current = await loadQuoteForDocument(queryClient, quote.id);
      assertEmailSnapshotUnchanged(
        quoteEmailRenderInputs(current.quote, current.monedaCodigo),
        quoteEmailRenderInputs(quote, monedaCodigo),
        QUOTE_EMAIL_STALE_MESSAGE,
      );

      const pdfBlob = await generateQuotePdfBlob(quote, monedaCodigo);
      const attachment = await buildGoogleEmailAttachment(
        pdfBlob,
        attachmentName,
        "application/pdf",
        "El PDF de la cotización excede el límite de 25 MB permitido para adjuntos."
      );

      await googleSendEmail({
        ...content,
        attachments: [attachment],
        // nucleo-erp#1915: el backend valida el permiso y el alcance de este documento.
        documento_tipo: "cotizacion",
        documento_id: quote.id,
      });

      return { recipient: content.to, subject: content.subject };
    },
    onSuccess: ({ recipient }) => {
      toast.success(`Correo enviado a ${recipient.toLocaleLowerCase()}`);
    },
    onError: (error) => {
      toast.error(sendDocumentEmailErrorMessage(error, "No se pudo enviar el correo de la cotizacion."));
    },
  });
};
