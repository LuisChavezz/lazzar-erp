import { sanitizeDecimalInput } from "./decimal";
import { formatQuantityValue } from "./formatCurrency";

/** Aviso de un campo de piezas enteras al teclear un punto o una coma. */
export const WHOLE_PIECES_MESSAGE = "Solo piezas enteras: no se aceptan decimales.";

/** Aviso al pasar del máximo: la cantidad no se ajusta, hay que corregirla. */
export const quantityOverMaxMessage = (max: number): string =>
  `El máximo es ${formatQuantityValue(max)}: corrige la cantidad para continuar.`;

/** Problema de una línea con un decimal en un campo de piezas enteras (validación al enviar). */
export const wholePiecesLineIssue = (nombre: string): string =>
  `«${nombre}»: solo piezas enteras, no se aceptan decimales.`;

/**
 * ¿Lo capturado trae punto o coma? En un campo de piezas enteras es un decimal
 * rechazado: `DecimalQuantityInput` se lo pasa tal cual al consumidor ("1.5")
 * para que ESTE sepa que la línea es inválida y no la tome por vacía (EC-1087).
 */
export const hasDecimalSeparator = (value: string): boolean => /[.,]/.test(value);

/** ¿La cantidad capturada pasa del máximo? ("" o no numérica: no.) */
export const isQuantityOverMax = (value: string, max: number): boolean => {
  const parsed = Number.parseFloat(value);
  return !Number.isNaN(parsed) && parsed > max;
};

export interface QuantityInputResult {
  /** La cantidad que vale (la que se captura o se envía). */
  value: string;
  /** Aviso visible para el usuario, o `null` si lo tecleado se aceptó tal cual. */
  notice: string | null;
  /**
   * Lo tecleado cuando se rechazó por decimal ("1.5"): el campo lo sigue
   * MOSTRANDO con el aviso, para que no se convierta en otro número (si se
   * conservara "1", el "5" siguiente daría 15). Mientras tanto `value` es "".
   */
  rejectedText?: string;
}

/**
 * Lee lo que se teclea en un campo de cantidad (EC-1087).
 *
 * - Piezas enteras (`decimalPlaces: 0`): un punto o una coma se RECHAZA con
 *   `WHOLE_PIECES_MESSAGE`: la cantidad queda vacía (no cuenta) y el campo
 *   muestra lo tecleado (`rejectedText`) hasta que se corrija. Antes el punto
 *   se descartaba en silencio y "1" "." "5" terminaba en 15.
 * - Por encima de `max`: NO se ajusta. Lo tecleado queda (`value`) y se avisa
 *   con `quantityOverMaxMessage`; quien captura bloquea continuar mientras
 *   alguna cantidad pase de su máximo (`isQuantityOverMax`). Antes se topaba
 *   en silencio.
 * - Con decimales, `sanitizeDecimalInput` recorta a `decimalPlaces`, como antes.
 */
export function readQuantityInput(
  raw: string,
  { decimalPlaces, max }: { decimalPlaces: number; max?: number },
): QuantityInputResult {
  if (decimalPlaces === 0 && /[.,]/.test(raw)) {
    return { value: "", notice: WHOLE_PIECES_MESSAGE, rejectedText: raw.replace(/[^\d.,]/g, "") };
  }
  const sanitized = decimalPlaces === 0 ? raw.replace(/\D/g, "") : sanitizeDecimalInput(raw, decimalPlaces);
  if (sanitized === "") return { value: "", notice: null };
  const parsed = Number.parseFloat(sanitized);
  if (Number.isNaN(parsed)) return { value: "", notice: null };
  if (max !== undefined && parsed > max) return { value: sanitized, notice: quantityOverMaxMessage(max) };
  return { value: sanitized, notice: null };
}

/**
 * El problema de una cantidad capturada, o `null` si es válida: un decimal en
 * un campo de piezas enteras o una cantidad por encima del máximo. Es la regla
 * ÚNICA con que el campo pinta su aviso y con que quien captura bloquea
 * continuar (EC-1087).
 */
export const quantityIssue = (
  value: string,
  { decimalPlaces, max }: { decimalPlaces: number; max?: number },
): string | null => {
  if (decimalPlaces === 0 && hasDecimalSeparator(value)) return WHOLE_PIECES_MESSAGE;
  if (max !== undefined && isQuantityOverMax(value, max)) return quantityOverMaxMessage(max);
  return null;
};
