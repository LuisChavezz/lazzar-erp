import { sendZplToDevice } from "./sendZplToDevice";

/** Desenlace de un lote. Las primeras `sent` se confirmaron; con `failure`, la
 *  siguiente (`sent`, base 0) no, y las posteriores no se intentaron. */
export interface SendZplBatchResult {
  sent: number;
  total: number;
  failure: { detail: string | null; timedOut: boolean } | null;
  /** `shouldStop` cortó el lote: quien llama ya no debe tocar su estado. */
  stopped: boolean;
}

interface SendZplBatchOptions {
  /** Antes de cada envío, con el número (base 1) de la etiqueta que sale. */
  onProgress?: (current: number, total: number) => void;
  /** Se consulta al terminar cada envío (p. ej. el diálogo se desmontó). */
  shouldStop?: () => boolean;
}

/**
 * Envía varios ZPL a la impresora, uno por uno y en orden, y se DETIENE en el
 * primer error o en la primera etiqueta sin confirmar: no tiene sentido seguir
 * enviando a una impresora atascada. Nunca rechaza, igual que `sendZplToDevice`.
 */
export async function sendZplBatch(
  device: BrowserPrintDevice,
  zpls: readonly string[],
  { onProgress, shouldStop }: SendZplBatchOptions = {},
): Promise<SendZplBatchResult> {
  const total = zpls.length;
  let sent = 0;
  for (const zpl of zpls) {
    onProgress?.(sent + 1, total);
    const result = await sendZplToDevice(device, zpl);
    if (result.ok) sent += 1;
    const failure = result.ok ? null : { detail: result.detail, timedOut: result.timedOut };
    const stopped = shouldStop?.() ?? false;
    if (stopped || failure) return { sent, total, failure, stopped };
  }
  return { sent, total, failure: null, stopped: false };
}
