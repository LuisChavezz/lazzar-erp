import { lineFieldMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";
import type { ResurtidoDraftLine } from "./resurtidoDraft";

export type ResurtidoGeneralField = "sucursal" | "fecha_compromiso" | "notas" | "lineas" | "pedidos";

export interface ResurtidoErrors {
  general: Partial<Record<ResurtidoGeneralField, string>>;
  /** Mensaje por `key` del renglón en captura. */
  porLinea: Record<string, string>;
}

export const NO_RESURTIDO_ERRORS: ResurtidoErrors = { general: {}, porLinea: {} };

const asText = (v: unknown): string | undefined =>
  typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : undefined;

/** Campos del renglón en el orden en que se prefiere su mensaje. */
const LINE_FIELD_PRIORITY = ["sku", "variante", "producto", "cantidad"] as const;

/**
 * Errores del `POST /produccion/pre-ordenes/` (alta de resurtido).
 *
 * - Generales (`sucursal`, `fecha_compromiso`, `notas`, `pedidos`): string o lista.
 * - `lineas` por renglón (nucleo-erp#1601): dict con solo los renglones que
 *   fallaron, por su posición en lo enviado (`{"1": {"sku": ["..."]}}`); la
 *   lista alineada de antes (`[{}, {...}]`) se sigue leyendo. Lo enviado es
 *   `enviadas` 1:1, así que la posición es la del renglón en captura.
 * - `lineas` de la lista entera (`["Indica al menos un SKU."]`, o un string):
 *   va a `general.lineas`.
 *
 * Un renglón cuya posición no está en `enviadas` va a `general.lineas` (si está
 * vacío). Solo se lee `lineas`: el formulario nunca manda el alias `tallas`.
 */
export function parseResurtidoErrors(error: unknown, enviadas: readonly ResurtidoDraftLine[]): ResurtidoErrors {
  const data = (error as { response?: { data?: unknown } })?.response?.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return NO_RESURTIDO_ERRORS;
  const raw = data as Record<string, unknown>;

  const general: ResurtidoErrors["general"] = {};
  for (const key of ["sucursal", "fecha_compromiso", "notas", "pedidos"] as const) {
    const msg = asText(raw[key]);
    if (msg) general[key] = msg;
  }

  const porLinea: Record<string, string> = {};
  const { lines, listMessages } = readDrfLineErrors(raw.lineas);
  if (listMessages[0]) general.lineas = listMessages[0];
  lines.forEach(({ index, error: lineError }) => {
    const linea = enviadas[index];
    if (!linea) {
      // Posición fuera de lo enviado: no hay fila que marcar, pero el motivo se dice.
      general.lineas ??= lineFieldMessages(lineError)[0]?.message;
      return;
    }
    const fields =
      lineError && typeof lineError === "object" && !Array.isArray(lineError)
        ? (lineError as Record<string, unknown>)
        : {};
    const msg =
      LINE_FIELD_PRIORITY.map((field) => asText(fields[field])).find(Boolean) ??
      lineFieldMessages(lineError)[0]?.message;
    if (msg) porLinea[linea.key] = msg;
  });

  return { general, porLinea };
}
