/**
 * Una `Idempotency-Key` nueva: un UUID v4 (el backend rechaza otra forma, EC-1031).
 *
 * `crypto.randomUUID` solo existe en un contexto seguro (HTTPS o localhost); en
 * otro (la app servida por la IP de la red en desarrollo) se arma el mismo UUID
 * v4 con `crypto.getRandomValues`, que sí está siempre.
 */
export const newIdempotencyKey = (): string => {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // versión 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variante RFC 4122
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
