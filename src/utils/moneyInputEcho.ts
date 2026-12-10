/**
 * Detección de ecos para `MoneyInput` (EC-1086).
 *
 * En un formulario pesado el valor que el campo emitió vuelve como `value`
 * (eco) con retraso, a veces cuando el usuario ya tecleó la siguiente tecla.
 * Ese eco viejo no debe reescribir lo tecleado. Para reconocerlo se compara
 * por valor NORMALIZADO: el eco de un consumidor con estado numérico (`75`)
 * debe coincidir con lo emitido (`"75."`, `"75.0"`).
 */

/**
 * Forma comparable de un importe: número canónico como string ("75." → "75",
 * "0.50" → "0.5"), "" para vacío, y el texto tal cual si no es número ("-").
 */
export const normalizeMoneyValue = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  if (text === "") return "";
  const parsed = Number(text);
  return Number.isNaN(parsed) ? text : String(parsed);
};

/**
 * Formas en que un valor emitido puede volver como eco. Un consumidor numérico
 * guarda `Number(raw)` con NaN → 0, así que lo vacío o "-" vuelve como `0`.
 */
export const echoFormsOf = (raw: string): string[] => {
  const normalized = normalizeMoneyValue(raw);
  return Number.isNaN(Number(raw.trim() === "" ? "x" : raw)) ? [normalized, "0"] : [normalized];
};

/** Valor de `value` como texto numérico sin formato para `NumericFormat`. */
export const moneyValueText = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? "" : String(value);
