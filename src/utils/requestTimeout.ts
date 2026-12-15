import { AxiosError, isAxiosError } from "axios";

/** Mensaje genérico de una petición que venció su tope de tiempo (EC-939). */
export const REQUEST_TIMEOUT_MESSAGE = "El servidor tardó demasiado en responder. Intenta de nuevo.";

/** El texto que Axios pone a un timeout cuando no hay `timeoutErrorMessage`. */
const AXIOS_TIMEOUT_MESSAGE = /timeout/i;

/** El rechazo de un `fetch` que venció `AbortSignal.timeout` (`DOMException` `TimeoutError`). */
const isFetchTimeoutError = (error: unknown): boolean =>
  typeof DOMException !== "undefined" &&
  error instanceof DOMException &&
  error.name === "TimeoutError";

/**
 * ¿La petición venció su tope de tiempo (`timeout` de Axios o la señal de un
 * `fetch`)? Regla ÚNICA para
 * distinguir un timeout de los demás cortes sin respuesta (EC-939).
 *
 * - `ETIMEDOUT`: el código de un timeout en `v1_api` y `api`, que activan
 *   `transitional.clarifyTimeoutError`. Es también el de un corte por tiempo de
 *   la conexión en Node.
 * - `ECONNABORTED` cuenta SOLO si su mensaje es el del timeout ("timeout of
 *   30000ms exceeded"): es el código de un timeout en un cliente sin
 *   `clarifyTimeoutError`, pero también el de una petición que abortó el
 *   navegador ("Request aborted"), que no es un timeout.
 * - Un `DOMException` `TimeoutError`: un `fetch` cortado por
 *   `AbortSignal.timeout(ms)` (EC-1104), solo o combinado con otra señal por
 *   `withTimeoutSignal`.
 *
 * Una cancelación (`ERR_CANCELED`, la `signal` de TanStack Query al desmontar,
 * un `AbortError` de un `fetch`) nunca es un timeout.
 */
export const isRequestTimeoutError = (error: unknown): boolean => {
  if (isFetchTimeoutError(error)) return true;
  if (!isAxiosError(error)) return false;
  if (error.code === AxiosError.ETIMEDOUT) return true;
  return error.code === AxiosError.ECONNABORTED && AXIOS_TIMEOUT_MESSAGE.test(error.message);
};

/** Una señal con tope y cómo soltar lo que se reservó para ella. */
export interface TimeoutSignal {
  signal: AbortSignal;
  /** Suelta el temporizador y el listener del respaldo; llamarlo al terminar. */
  cleanup: () => void;
}

/**
 * Señal que se aborta cuando se aborta `signal` (si la hay) o cuando pasan `ms`,
 * con un `DOMException` `TimeoutError` en el segundo caso, que
 * `isRequestTimeoutError` reconoce (EC-1104).
 *
 * Usa `AbortSignal.any` cuando existe. Falta en navegadores que Next sí soporta
 * (Safari 16.4–17.3, Firefox 111–123, Chrome 111–115): ahí arma la combinación
 * con un `AbortController`, un `setTimeout` y un listener sobre `signal`, que
 * `cleanup` suelta. Sin `signal` basta `AbortSignal.timeout`.
 */
export const withTimeoutSignal = (signal: AbortSignal | undefined, ms: number): TimeoutSignal => {
  if (!signal) return { signal: AbortSignal.timeout(ms), cleanup: () => {} };
  if (typeof AbortSignal.any === "function") {
    return { signal: AbortSignal.any([signal, AbortSignal.timeout(ms)]), cleanup: () => {} };
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort(signal.reason);
  const timer = setTimeout(
    () => controller.abort(new DOMException("The operation timed out.", "TimeoutError")),
    ms,
  );
  const cleanup = () => {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  };
  if (signal.aborted) {
    cleanup();
    controller.abort(signal.reason);
  } else {
    signal.addEventListener("abort", onAbort, { once: true });
    controller.signal.addEventListener("abort", cleanup, { once: true });
  }
  return { signal: controller.signal, cleanup };
};
