import { isAxiosError } from "axios";
import { lineFieldMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";
import type { ReceiptCreatePayload } from "../interfaces/receipt-onboarding.interface";

/**
 * Llaves de la RAÍZ del 400 con las que el alta dice que el documento de origen
 * elegido ya no se puede recibir:
 * - `salida_maquila`: SM ya recibida, cancelada, inexistente o de otra OP
 *   (nucleo-erp #1217, EC-912);
 * - `orden_compra` / `orden_produccion`: no encontrada o sin acceso;
 * - `estatus`: la OC/OP ya no está disponible para recepción (EC-1032);
 * - `proveedor`: la OC no tiene proveedor asignado. No es una foto vieja (la
 *   lista la sigue ofreciendo), pero nada en el paso 2 lo corrige.
 * En este endpoint ninguna lleva un error que se corrija en el paso 2. Los de
 * formato de esos campos llegan anidados en `recepcion`, que no cuenta.
 */
const SOURCE_REJECTION_KEYS = [
  "salida_maquila",
  "orden_compra",
  "orden_produccion",
  "estatus",
  "proveedor",
] as const;

/**
 * ¿El backend rechazó el documento de origen (OC, OP o SM) de la recepción?
 * Se decide por la llave, nunca por el texto. El flujo vuelve al paso 1 con el
 * onboarding releído y el mensaje del backend en el toast. Los demás 400
 * (`detalle`, `almacen`, `ubicacion`…) dejan al usuario en el formulario para
 * corregir. Los "sin productos / sin piezas pendientes" aún llegan en
 * `detalle` y por eso no cuentan; cuando el backend los mueva a la llave de su
 * origen quedan cubiertos sin cambiar nada aquí.
 */
export const isReceiptSourceRejection = (error: unknown): boolean => {
  if (!isAxiosError(error) || error.response?.status !== 400) return false;
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  return SOURCE_REJECTION_KEYS.some((key) => key in data);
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

export interface ReceiptLineErrors {
  /** Mensaje por id de renglón (el `id` del renglón del formulario). */
  porRenglon: Record<number, string>;
  /** `true` si TODO el 400 se pudo repartir en renglones (no hace falta toast). */
  completo: boolean;
}

/**
 * Subcampos de un renglón que el formulario no manda (ni tiene dónde pintar):
 * `ubicacion`, `lote` y `serie`. Van al toast, no a la fila. Que falte la
 * ubicación en un almacén que la exige ya no llega aquí, sino en la raíz, bajo
 * `almacen` ("El almacén exige ubicación en cada renglón.", nucleo-erp#1629),
 * que también va al toast; el renglón queda como defensa del backend.
 */
const FIELDS_NOT_IN_FORM = new Set(["ubicacion", "lote", "serie"]);

/**
 * Reparte el 400 del alta de recepción entre sus renglones (EC-919).
 *
 * Desde nucleo-erp#1601 el error de un renglón llega en `detalle` por su
 * posición en el payload, con la forma de DRF 3.18: dict con solo el renglón
 * que falló (`{"1": {"cantidad_recibida": ["Excede la cantidad pendiente por
 * recibir."]}}`; la vista para en el primero). La lista alineada de antes
 * (`[{}, {...}]`) se sigue leyendo; ver `readDrfLineErrors`. Desde
 * nucleo-erp#1628 el mensaje ya no repite "El renglón #N (…)": se pinta tal
 * cual junto a la fila.
 * `ubicacion`, `lote` y `serie` también pueden llegar en el renglón, pero el
 * formulario no los manda: van al toast (`FIELDS_NOT_IN_FORM`).
 * Un mensaje suelto (string o lista de strings, en la lista o en la posición
 * de un renglón) es de la recepción entera, no de una fila: no se ubica. Eso,
 * u otra llave, deja `completo` en `false`: el toast lo dice.
 */
export const receiptLineErrors = (error: unknown, lineIds: readonly number[]): ReceiptLineErrors => {
  const vacio = { porRenglon: {}, completo: false };
  if (!isAxiosError(error) || error.response?.status !== 400) return vacio;
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return vacio;

  const porRenglon: Record<number, string> = {};
  let sinUbicar = Object.keys(data).some((key) => key !== "detalle");
  const { lines, listMessages } = readDrfLineErrors((data as Record<string, unknown>).detalle);

  // Mensaje suelto de la lista ("La orden de compra no tiene productos para
  // recibir."): es de la recepción entera, no de un renglón.
  if (listMessages.length > 0) sinUbicar = true;
  lines.forEach(({ index, error: lineError }) => {
    // Un mensaje suelto (`"..."` o `["..."]`) lo arma la vista a mano
    // (`_error_detalle`), no el serializer: su posición en la lista no dice de
    // qué renglón habla. Es un error general (toast).
    if (typeof lineError === "string" || Array.isArray(lineError)) {
      sinUbicar = true;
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
    else porRenglon[id] ??= message;
  });

  return { porRenglon, completo: !sinUbicar && Object.keys(porRenglon).length > 0 };
};
