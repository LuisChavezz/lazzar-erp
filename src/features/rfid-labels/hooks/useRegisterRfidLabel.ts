import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { isNonJsonResponseError } from "@/src/utils/assertJsonResponse";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { readableTextBody, requestFailureMessage } from "@/src/utils/requestFailureMessage";
import { registrarRfidLabelImpresion } from "../services/actions";

/** Clasificación del rechazo, para que la UI pueda resaltar los dos casos
 *  conocidos además de mostrar el mensaje. */
export type RfidRegisterErrorKind = "epc" | "sucursal" | "generic";

export interface ParsedRfidRegisterError {
  kind: RfidRegisterErrorKind;
  message: string;
}

const SUCURSAL_RE = /sucursal/i;
const EPC_RE = /epc/i;

/**
 * Normaliza el error de `POST /onboarding/` a un mensaje claro. Los dos rechazos
 * conocidos llegan en formas distintas del backend:
 *
 *  - EPC duplicado: 409 con `{ detail }` (carrera en `store_impresion`) o 400
 *    con `{ etiquetas: [...] }` (pre-chequeo del serializer).
 *  - Sucursal faltante: 400 como arreglo plano `["El usuario no tiene una
 *    sucursal asignada..."]` (DRF `ValidationError` con string), que también
 *    puede caer en `non_field_errors`.
 *
 * Se cubre además la forma `{ error }` (que usa el GET del onboarding) y los
 * errores de campo estándar de DRF, con un fallback genérico que nunca deja el
 * mensaje vacío.
 */
export function parseRfidRegisterError(error: unknown): ParsedRfidRegisterError {
  const wrap = (message: string): ParsedRfidRegisterError => {
    if (EPC_RE.test(message)) return { kind: "epc", message };
    if (SUCURSAL_RE.test(message)) return { kind: "sucursal", message };
    return { kind: "generic", message };
  };

  if (!(error instanceof AxiosError)) {
    return { kind: "generic", message: "No se pudo registrar la impresión." };
  }

  // Sin respuesta legible (timeout, red, 5xx sin JSON ni texto): el texto en
  // español, nunca el de axios ni la página HTML del error (EC-1090). Que el
  // registro pudo haber quedado hecho lo agrega quien muestra el mensaje
  // (`isUncertainRegisterOutcome`, `RFID_REGISTER_UNCERTAIN_NOTE`).
  const unreadable = requestFailureMessage(error);
  if (unreadable) return { kind: "generic", message: unreadable };

  const status = error.response?.status;
  const data = error.response?.data;

  // Texto plano: solo si es un mensaje (no vacío ni una página HTML).
  const text = readableTextBody(data);
  if (text) return wrap(text);

  // Arreglo plano `["mensaje"]` — así llega la sucursal faltante.
  if (Array.isArray(data)) {
    const message = firstDrfMessage(data);
    if (message) return wrap(message);
  }

  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    // Orden de prioridad: EPC (etiquetas/detail) antes que campos genéricos.
    const message =
      firstDrfMessage(record.etiquetas) ??
      firstDrfMessage(record.detail) ??
      firstDrfMessage(record.non_field_errors) ??
      (typeof record.error === "string" ? record.error : firstDrfMessage(record.error)) ??
      firstDrfMessage(record.producto_variante) ??
      firstDrfMessage(record.producto) ??
      firstDrfMessage(record.cantidad);
    if (message) {
      // El 409 SIEMPRE es colisión de EPC aunque el texto no diga "epc".
      if (status === 409) return { kind: "epc", message };
      return wrap(message);
    }
  }

  if (status === 409) {
    return {
      kind: "epc",
      message: "Uno o más códigos EPC ya están registrados.",
    };
  }

  return { kind: "generic", message: "No se pudo registrar la impresión." };
}

/**
 * Lo que se agrega al motivo cuando el fallo es incierto
 * (`isUncertainRegisterOutcome`): no se puede afirmar que no se registró.
 * Reintentar el MISMO lote con RFID no lo duplica (sus EPCs chocarían), pero
 * sin RFID sí podría, así que se pide revisar el historial antes.
 */
export const RFID_REGISTER_UNCERTAIN_NOTE =
  "Es posible que la impresión sí se haya registrado: revisa el historial antes de reintentar o de imprimir de nuevo.";

/**
 * ¿El fallo del registro deja la duda de si el backend hizo commit? Sí cuando
 * no hubo respuesta (red caída, timeout, petición abortada) o el servidor
 * respondió 5xx —un proxy puede devolver 502/504 después de que la vista
 * terminó—. Un 4xx es un rechazo definitivo: `store_impresion` corre en una
 * transacción y la validación ocurre antes de escribir, así que no persistió
 * nada. Un error que no es de Axios se trata como incierto por precaución, igual
 * que un 200 que no es JSON (`isNonJsonResponseError`, EC-1104).
 */
export function isUncertainRegisterOutcome(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return true;
  if (isNonJsonResponseError(error)) return true;
  const status = error.response?.status;
  return status === undefined || status >= 500;
}

/**
 * Registra la impresión (`POST /onboarding/`). Al tener éxito invalida DOS
 * cachés:
 *
 *  - `["etiquetas-rfid"]` (el historial) para que el nuevo evento aparezca de
 *    inmediato.
 *  - `["etiquetas-rfid-onboarding"]` (el preview) porque al registrar se
 *    PERSISTEN los EPCs de ese preview: reusarlos en otra impresión chocaría
 *    con el índice único de EPC (400/409). Invalidar fuerza a regenerar EPCs
 *    frescos en la siguiente vista previa —clave para reintentar tras un fallo
 *    parcial y para una segunda impresión del mismo SKU/cantidad—.
 *
 * NO emite toast: el consumidor decide el mensaje según el resultado REAL de la
 * impresión (éxito total vs. registrada con fallo), y captura el error vía
 * `mutateAsync` para clasificarlo con `parseRfidRegisterError`.
 */
export const useRegisterRfidLabel = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: registrarRfidLabelImpresion,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["etiquetas-rfid"] });
      queryClient.invalidateQueries({ queryKey: ["etiquetas-rfid-onboarding"] });
    },
  });
};
