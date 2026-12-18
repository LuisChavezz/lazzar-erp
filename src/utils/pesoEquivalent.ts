const DECIMAL_REGEX = /^(-?)(\d+)(?:\.(\d+))?$/;

/** "580.00" → { units: 58000, scale: 2 }; `null` si no es un decimal. */
const parseDecimal = (value: string): { units: bigint; scale: number } | null => {
  const match = DECIMAL_REGEX.exec(value.trim());
  if (!match) return null;
  const [, sign, integer, fraction = ""] = match;
  const units = BigInt(integer + fraction);
  return { units: sign ? -units : units, scale: fraction.length };
};

/**
 * Equivalente en pesos de un importe en otra moneda: `importe × tipo_cambio`,
 * redondeado a centavos con HALF_UP (el medio centavo se aleja del cero), la
 * misma regla que `a_mxn` del backend (`finanzas/utils/moneda.py`), que no
 * devuelve este dato. Los dos llegan como decimal en texto y se multiplican como
 * enteros (`BigInt`), nunca en punto flotante: 18 dígitos no caben en un
 * `number`. `BigInt(...)` y no literales `1n`: el `target` es ES2017.
 *
 * `null` si falta alguno de los dos o no es un decimal: sin tipo de cambio no
 * hay equivalente, y nunca se supone 1.
 */
export const pesoEquivalent = (
  amount: string | null | undefined,
  tipoCambio: string | null | undefined,
): string | null => {
  const importe = parseDecimal(amount ?? "");
  const tasa = parseDecimal(tipoCambio ?? "");
  if (!importe || !tasa) return null;

  const zero = BigInt(0);
  const ten = BigInt(10);
  const product = importe.units * tasa.units;
  const negative = product < zero;
  const absolute = negative ? -product : product;
  // Se lleva a 3 decimales o más para que siempre haya un dígito que redondear.
  const scale = Math.max(importe.scale + tasa.scale, 3);
  const padded = absolute * BigInt("1" + "0".repeat(scale - importe.scale - tasa.scale));
  const divisor = BigInt("1" + "0".repeat(scale - 2));
  const half = (divisor / ten) * BigInt(5);
  const cents = ((padded + half) / divisor).toString().padStart(3, "0");
  const sign = negative && !/^0+$/.test(cents) ? "-" : "";
  return `${sign}${cents.slice(0, -2)}.${cents.slice(-2)}`;
};
