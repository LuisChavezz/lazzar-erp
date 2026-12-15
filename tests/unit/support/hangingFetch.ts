/**
 * Apoyo para probar el tope de los `fetch` (EC-1104) sin esperar 30 s.
 *
 * - `hangingFetch`: un `fetch` que nunca responde y solo termina cuando se
 *   aborta su `signal`, rechazando con `signal.reason` como el `fetch` real (un
 *   `DOMException` `TimeoutError` si lo cortó `AbortSignal.timeout`).
 * - `shortenAbortTimeouts`: sustituye `AbortSignal.timeout` por uno de `ms`
 *   milisegundos reales y anota el tope que pidió el código. Devuelve cómo
 *   restaurarlo; llamarlo en un `finally`.
 */
export const hangingFetch = (_input: unknown, init?: RequestInit): Promise<Response> =>
  new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) return; // Sin señal no hay forma de terminar: así se colgaba antes.
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });

export const shortenAbortTimeouts = (ms = 50) => {
  const original = AbortSignal.timeout;
  const requested: number[] = [];
  AbortSignal.timeout = (requestedMs: number) => {
    requested.push(requestedMs);
    return original.call(AbortSignal, ms);
  };
  return {
    requested,
    restore: () => {
      AbortSignal.timeout = original;
    },
  };
};
