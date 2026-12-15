/**
 * El `400 {"estatus"}` de `POST /finanzas/facturas/{id}/cancelar/` cuando la
 * factura tiene documentos vigentes que dependen de ella
 * (`exigir_sin_relacionados_vigentes`, nucleo-erp#1885) llega como UN solo
 * texto con los pasos numerados dentro:
 *
 *   "La factura tiene documentos vigentes…; antes de cancelarla: 1) … . 2) … .
 *    Después cancela la factura. El ERP no convierte lo cobrado en saldo a favor
 *    del cliente."
 *
 * `splitNumberedSteps` lo separa en introducción, pasos y cierre para pintarlo
 * como lista. Solo lee la FORMA ("N) " con N consecutivo desde 1), no frases
 * concretas del backend, y nunca descarta texto: `joinNumberedSteps` vuelve a
 * armar el original (salvo espacios repetidos). Si el texto no trae ese patrón,
 * devuelve `null` y el mensaje se muestra tal cual.
 */
export interface NumberedSteps {
  /** Lo anterior al paso 1 (puede quedar vacío). */
  intro: string;
  /** Cada paso SIN su marcador "N) ", en orden. */
  steps: string[];
  /** Lo posterior al último paso: las oraciones que lo cierran (puede quedar vacío). */
  outro: string;
}

/** "N) " precedido de inicio o de un espacio: no confunde un "…001)" de un UUID. */
const STEP_MARKER = /(^|\s)(\d+)\)\s/g;

/**
 * Fin del último paso: el primer punto seguido de espacio y de una mayúscula
 * ("… contrapóliza). Después cancela la factura."). Lo que sigue es el cierre.
 */
const LAST_STEP_END = /\.\s+(?=\p{Lu})/u;

export const splitNumberedSteps = (text: string): NumberedSteps | null => {
  const markers: { start: number; contentStart: number }[] = [];
  for (const match of text.matchAll(STEP_MARKER)) {
    if (Number(match[2]) !== markers.length + 1) continue;
    const start = (match.index ?? 0) + match[1].length;
    markers.push({ start, contentStart: (match.index ?? 0) + match[0].length });
  }
  if (markers.length === 0) return null;

  const steps = markers.map(({ contentStart }, index) =>
    text.slice(contentStart, markers[index + 1]?.start ?? text.length).trim(),
  );
  let outro = "";
  const last = steps[steps.length - 1];
  const end = LAST_STEP_END.exec(last);
  if (end) {
    steps[steps.length - 1] = last.slice(0, end.index + 1).trim();
    outro = last.slice(end.index + end[0].length).trim();
  }
  if (steps.some((step) => step.length === 0)) return null;
  return { intro: text.slice(0, markers[0].start).trim(), steps, outro };
};

/** El texto de vuelta, con sus marcadores: el inverso de `splitNumberedSteps`. */
export const joinNumberedSteps = ({ intro, steps, outro }: NumberedSteps): string =>
  [intro, ...steps.map((step, index) => `${index + 1}) ${step}`), outro]
    .filter((part) => part.length > 0)
    .join(" ");

/**
 * Cuánto dura el toast de un fallo de la cancelación: el de los pasos es largo
 * y con los 4 s por defecto de `react-hot-toast` no alcanza a leerse. Con pasos,
 * más que `toastWarning` (8 s); sin ellos, el valor por defecto.
 */
export const INVOICE_CANCEL_STEPS_TOAST_MS = 12_000;

export const invoiceCancelErrorToastOptions = (message: string): { duration: number } | undefined =>
  splitNumberedSteps(message) ? { duration: INVOICE_CANCEL_STEPS_TOAST_MS } : undefined;
