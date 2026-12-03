import { isAxiosError } from "axios";
import { lineFieldMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";
import type { ReceiptCreatePayload } from "../interfaces/receipt-onboarding.interface";

/**
 * ¿El backend rechazó la SM de la recepción? 400 con la llave `salida_maquila`
 * (SM ya recibida, cancelada, inexistente o de otra OP; nucleo-erp #1217). La
 * SM elegida dejó de ser recibible: el flujo vuelve al paso 1 (EC-912). Los
 * demás 400 dejan al usuario en el formulario para corregir.
 */
export const isSalidaMaquilaRejection = (error: unknown): boolean => {
  if (!isAxiosError(error) || error.response?.status !== 400) return false;
  const data: unknown = error.response.data;
  return !!data && typeof data === "object" && "salida_maquila" in data;
};

/**
 * Id del renglón de la orden (o de la SM de OB/OR) de cada renglón del POST, en
 * el MISMO orden en que viajan: el backend nombra un renglón por su posición en
 * el payload (`#N`, 1 = el primero).
 */
export const receiptPayloadLineIds = (payload: ReceiptCreatePayload): number[] =>
  payload.detalle.map((d) =>
    "orden_compra_detalle" in d
      ? d.orden_compra_detalle
      : "orden_produccion_detalle" in d
        ? d.orden_produccion_detalle
        : d.salida_maquila_detalle,
  );

/**
 * "El renglón #2 (orden_produccion_detalle 40, SKU X) excede…" → "Excede…": la
 * referencia sobra junto al renglón (y su id interno no le dice nada a nadie).
 * Un mensaje que no empieza así se deja igual.
 */
const sinReferencia = (message: string): string => {
  const rest = message.replace(/^El renglón #\d+(?: \([^)]*\))?\s*/, "");
  if (rest === message || !rest) return message;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
};

export interface ReceiptLineErrors {
  /** Mensaje por id de renglón (el `id` del renglón del formulario). */
  porRenglon: Record<number, string>;
  /** `true` si TODO el 400 se pudo repartir en renglones (no hace falta toast). */
  completo: boolean;
}

/**
 * Subcampos de un renglón que el formulario no manda (ni tiene dónde pintar):
 * `ubicacion` ("La ubicación es requerida para este almacén." es regla del
 * almacén, no del renglón), `lote` y `serie`. Van al toast, no a la fila.
 */
const FIELDS_NOT_IN_FORM = new Set(["ubicacion", "lote", "serie"]);

/**
 * Reparte el 400 del alta de recepción entre sus renglones (EC-919).
 *
 * Desde nucleo-erp#1601 el error de un renglón llega en `detalle` por su
 * posición en el payload, con la forma de DRF 3.18: dict con solo el renglón
 * que falló (`{"1": {"cantidad_recibida": ["El renglón #2 (…) excede…"]}}`;
 * la vista para en el primero). La lista alineada de antes (`[{}, {...}]`)
 * se sigue leyendo; ver `readDrfLineErrors`. El mensaje trae aún "El renglón
 * #N (…)", que sobra junto a la fila y se quita (`sinReferencia`).
 * `ubicacion`, `lote` y `serie` también llegan en el renglón, pero el
 * formulario no los manda: van al toast (`FIELDS_NOT_IN_FORM`).
 * Un mensaje suelto (string o lista de strings) se ubica solo por su texto
 * ("El renglón #N …"), nunca por su posición. Lo que no se pueda ubicar (otra
 * llave, o un mensaje sin `#N` como "La recepción debe tener al menos un
 * renglón…") queda fuera y `completo` es `false`: el toast lo dice.
 */
export const receiptLineErrors = (error: unknown, lineIds: readonly number[]): ReceiptLineErrors => {
  const vacio = { porRenglon: {}, completo: false };
  if (!isAxiosError(error) || error.response?.status !== 400) return vacio;
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return vacio;

  const porRenglon: Record<number, string> = {};
  let sinUbicar = Object.keys(data).some((key) => key !== "detalle");
  const { lines, listMessages } = readDrfLineErrors((data as Record<string, unknown>).detalle);

  // Mensaje que nombra su renglón en el texto ("El renglón #N …").
  const ubicarPorTexto = (message: string) => {
    const match = /renglón #(\d+)/.exec(message);
    const id = match ? lineIds[Number(match[1]) - 1] : undefined;
    if (id === undefined) sinUbicar = true;
    else porRenglon[id] ??= sinReferencia(message);
  };

  listMessages.forEach(ubicarPorTexto);
  lines.forEach(({ index, error: lineError }) => {
    // Un mensaje suelto (`"..."` o `["..."]`) lo arma la vista a mano
    // (`_error_detalle`), no el serializer: su posición en la lista no dice de
    // qué renglón habla. Solo el texto ("El renglón #N …") lo ubica; si no lo
    // nombra, es un error general (toast).
    if (typeof lineError === "string" || Array.isArray(lineError)) {
      const sueltos = (Array.isArray(lineError) ? lineError : [lineError]).filter(
        (m): m is string => typeof m === "string" && m.length > 0,
      );
      if (sueltos.length === 0) sinUbicar = true;
      sueltos.forEach(ubicarPorTexto);
      return;
    }
    // Error por posición: `{cantidad_recibida: [...]}`.
    const fieldMessages = lineFieldMessages(lineError);
    if (fieldMessages.some(({ field }) => field !== undefined && FIELDS_NOT_IN_FORM.has(field))) {
      sinUbicar = true;
    }
    const message = fieldMessages.find(
      ({ field }) => field === undefined || !FIELDS_NOT_IN_FORM.has(field),
    )?.message;
    if (!message) return;
    const id = lineIds[index];
    if (id === undefined) sinUbicar = true;
    else porRenglon[id] ??= sinReferencia(message);
  });

  return { porRenglon, completo: !sinUbicar && Object.keys(porRenglon).length > 0 };
};
