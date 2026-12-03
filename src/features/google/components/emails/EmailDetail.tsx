"use client";

import { useRef, useCallback } from "react";
import { ArrowLeftIcon, ExternalLinkIcon } from "@/src/components/Icons";
import { LoadingSkeleton } from "@/src/components/LoadingSkeleton";
import { formatDetailDate } from "./email.utils";
import { buildEmailDocument } from "./buildEmailDocument";
import { MetaRow, MetaRowRecipients } from "./MetaRow";
import { useGoogleMessage } from "../../hooks/useGoogleMessage";
import type { GoogleEmailMessage } from "../../interfaces/google.interface";

// --- Props ---

interface EmailDetailProps {
  message: GoogleEmailMessage;
  onBack: () => void;
}

// --- Componente ---

/**
 * Vista de detalle de un correo seleccionado.
 *
 * Obtiene el cuerpo completo del mensaje vía `useGoogleMessage` (useQuery).
 * Los metadatos del encabezado se muestran inmediatamente desde el objeto `message`
 * de la lista, sin esperar la respuesta del detalle.
 *
 * El cuerpo HTML se renderiza en un <iframe srcdoc sandbox="allow-same-origin">:
 *   - `sandbox` bloquea scripts, formularios, popups y navegación.
 *   - `allow-same-origin` permite acceder a `contentDocument` para ajustar la altura
 *     sin necesidad de postMessage ni scripts inyectados en el correo.
 *   - `srcdoc` no realiza ninguna petición de red al origen del frame.
 */
export const EmailDetail = ({ message, onBack }: EmailDetailProps) => {
  const { detail, isPending, isInitialError } = useGoogleMessage(message.id);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  // Encabezado: el del listado al instante; si el listado lo trajo vacío (un
  // mensaje que llegó solo como `{id}`), el del detalle en cuanto responde.
  const header = {
    subject: message.subject || detail?.subject || "",
    from: message.from_full || message.from || detail?.from_full || detail?.from || "",
    to: message.to || detail?.to || "",
    date: message.date || detail?.date || "",
  };

  /**
   * Ajusta la altura del iframe al contenido del documento interno.
   * Se invoca en el evento `onLoad` del iframe, momento en que
   * `contentDocument.body` ya está completamente renderizado.
   */
  const handleIframeLoad = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe?.contentDocument?.body) return;
    iframe.style.height = `${iframe.contentDocument.body.scrollHeight + 32}px`;
  }, []);

  return (
    <div className="flex flex-col h-full bg-white dark:bg-zinc-900">
      {/* Barra superior: botón de volver + enlace a Gmail */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-zinc-900">
        <button
          type="button"
          onClick={onBack}
          aria-label="Volver a la bandeja de entrada"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 cursor-pointer"
        >
          <ArrowLeftIcon className="w-4 h-4" aria-hidden="true" />
          Volver
        </button>

        {/*
         * Enlace directo al mensaje en la interfaz web de Gmail.
         * El ID del mensaje de la API de Gmail coincide con el hash de la URL.
         * target="_blank" + rel="noopener noreferrer" protege contra tab-napping.
         */}
        <a
          href={`https://mail.google.com/mail/u/0/#all/${message.id}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir este correo en Gmail"
          className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          <ExternalLinkIcon className="w-3.5 h-3.5" aria-hidden="true" />
          Abrir en Gmail
        </a>
      </div>

      {/* Contenido del mensaje — scrollea por dentro, la barra superior no se mueve */}
      <div className="flex-1 overflow-y-auto">
        <article className="max-w-3xl mx-auto w-full px-6 py-6">
        {/* Asunto */}
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-50 mb-5 leading-snug">
          {header.subject || "(Sin asunto)"}
        </h1>

        {/* Metadatos del mensaje — disponibles inmediatamente desde el listado */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-zinc-800/50 px-4 py-3 mb-6 space-y-1.5">
          <MetaRow label="De" value={header.from} />
          <MetaRowRecipients label="Para" value={header.to} />
          <MetaRow label="Fecha" value={formatDetailDate(header.date)} />
        </div>

        {/* Separador visual */}
        <div className="border-t border-slate-200 dark:border-slate-800" />

        {/* Cuerpo del correo */}
        <section aria-label="Cuerpo del correo">
          {isPending && (
            <div className="space-y-3 pt-6" aria-busy="true" aria-label="Cargando cuerpo del correo">
              <LoadingSkeleton className="h-4 w-full rounded" />
              <LoadingSkeleton className="h-4 w-5/6 rounded" />
              <LoadingSkeleton className="h-4 w-4/6 rounded" />
              <LoadingSkeleton className="h-40 w-full rounded-xl mt-4" />
            </div>
          )}

          {isInitialError && (
            <p className="text-sm text-rose-500 dark:text-rose-400 pt-6">
              No se pudo cargar el contenido del correo. Intenta de nuevo más tarde.
            </p>
          )}

          {!isPending && !isInitialError && detail && (
            detail.body_html ? (
              /*
               * Iframe sandboxed — contexto de navegación aislado.
               * sandbox="allow-same-origin" sin allow-scripts: bloquea scripts
               * del correo pero permite acceder a contentDocument para medir
               * el scrollHeight y ajustar la altura del iframe sin postMessage.
               */
              <iframe
                ref={iframeRef}
                title="Contenido del correo"
                srcDoc={buildEmailDocument(detail.body_html)}
                sandbox="allow-same-origin"
                onLoad={handleIframeLoad}
                className="w-full border-0 block pt-6"
                style={{ minHeight: 100 }}
                aria-label="Cuerpo del correo en HTML"
              />
            ) : (
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap pt-6">
                {detail.body_text || message.snippet || "(Sin contenido)"}
              </p>
            )
          )}
        </section>
      </article>
      </div>
    </div>
  );
};
