"use client";

import type { ReactNode } from "react";
import toast from "react-hot-toast";
import { CopyIcon, FileCode2Icon } from "@/src/components/Icons";
import { SectionTitle } from "@/src/components/DetailDialogPrimitives";

const DEFAULT_EMPTY_MESSAGE = "Sin ZPL registrado para esta impresión.";

interface RfidLabelZplBlockProps {
  zpl: string | null;
  /** Mensaje del estado vacío. El historial pasa el de
   *  `LABEL_ZPL_REJECTION_MESSAGE["sin-zpl"]`, el mismo motivo con el que se
   *  bloquea la reimpresión, para que ambos sitios digan exactamente lo mismo. */
  emptyMessage?: string;
  /** Contenido opcional bajo el bloque de ZPL —p. ej. la nota de "esto es una
   *  muestra representativa" del asistente cuando `cantidad > 1`—. Con `zpl`
   *  ausente no se renderiza (no aplica al estado vacío). */
  note?: ReactNode;
  /**
   * Qué copia "Copiar", cuando no es el `zpl` que se muestra (el historial copia
   * TODAS las etiquetas elegidas). Con esta prop el botón siempre está visible:
   * si `blockedReason` no es `null`, deshabilitado y con el motivo a la vista.
   * Sin ella, "Copiar" copia `zpl` y solo aparece cuando hay ZPL.
   */
  copy?: { zpls: string[]; blockedReason: string | null };
}

/**
 * Sección "ZPL generado": título + botón "Copiar" + bloque `<pre>` con el ZPL,
 * o el estado vacío cuando no hay ZPL. Extraída de `RfidLabelDetailDialog`
 * (mismo `handleCopyZpl` de ahí, ahora aquí) para reutilizarse en la vista
 * previa del asistente de "Nueva impresión" (`RfidLabelPrintStep`), que
 * muestra `zpl_individual[0]` como muestra representativa del lote.
 */
export function RfidLabelZplBlock({
  zpl,
  emptyMessage = DEFAULT_EMPTY_MESSAGE,
  note,
  copy,
}: RfidLabelZplBlockProps) {
  const copyText = copy ? copy.zpls.join("\n") : zpl;
  const blockedReason = copy?.blockedReason ?? null;
  const copyCount = copy?.zpls.length ?? 1;

  const handleCopy = async () => {
    if (!copyText || blockedReason !== null) return;
    try {
      if (!navigator.clipboard) {
        throw new Error("Clipboard API no disponible");
      }
      await navigator.clipboard.writeText(copyText);
      toast.success(
        copyCount > 1 ? `ZPL de ${copyCount} etiquetas copiado al portapapeles` : "ZPL copiado al portapapeles",
      );
    } catch {
      toast.error("No se pudo copiar el ZPL. Selecciónalo y cópialo manualmente.");
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-2">
        <SectionTitle>ZPL generado</SectionTitle>
        {(zpl || copy) && (
          <button
            type="button"
            onClick={handleCopy}
            disabled={blockedReason !== null}
            title={blockedReason ?? undefined}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <CopyIcon className="w-3.5 h-3.5" aria-hidden="true" />
            Copiar
          </button>
        )}
      </div>
      {zpl ? (
        <>
          <pre className="max-h-56 overflow-auto rounded-xl border border-slate-100 dark:border-white/10 bg-slate-50 dark:bg-zinc-800/60 px-3 py-2.5 font-mono text-[11px] leading-relaxed text-slate-700 dark:text-slate-300">
            {zpl}
          </pre>
          {note}
        </>
      ) : (
        <p className="flex items-center gap-1.5 rounded-xl border border-slate-100 dark:border-white/10 bg-slate-50 dark:bg-zinc-800/60 px-3 py-3 text-xs text-slate-400 dark:text-slate-500 italic">
          <FileCode2Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {emptyMessage}
        </p>
      )}
      {/* Un tooltip sobre un botón deshabilitado casi no se descubre. El vacío
          de arriba ya dice que falta el ZPL: no se repite. */}
      {blockedReason !== null && (zpl || blockedReason !== emptyMessage) && (
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          No se puede copiar: {blockedReason}
        </p>
      )}
    </div>
  );
}
