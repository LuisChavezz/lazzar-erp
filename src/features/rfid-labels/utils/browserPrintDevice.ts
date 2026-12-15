/**
 * Piezas puras de Browser Print que comparten la detección
 * (`detectBrowserPrintDevices`), el hook (`useBrowserPrintDevices`) y el envío
 * (`sendZplToDevice`). Viven aparte para que ninguno importe al otro en ciclo.
 */

/** Clave estable de un equipo: el `uid` cuando existe, el nombre si no. */
export function deviceKey(device: BrowserPrintDevice): string {
  return device.uid ?? device.name ?? "";
}

/** Normaliza el "detalle" que entregan los callbacks de error del SDK (que es
 *  `xhr.response`, casi siempre `""`) a algo mostrable, o `null` si no aporta
 *  nada. Compartido por la detección y por el envío. */
export function errorToText(detail: unknown): string | null {
  if (typeof detail === "string") return detail.trim() || null;
  if (detail == null) return null;
  try {
    const text = JSON.stringify(detail);
    return text && text !== "{}" ? text : null;
  } catch {
    return String(detail);
  }
}
