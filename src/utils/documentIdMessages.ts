import type { ParsedLineItemsError } from "@/src/utils/parseLineItemsDrfError";

/**
 * Mensajes del backend de pagos y cobros que nombran una cuenta por id INTERNO
 * ("La CxP 12 está en otra moneda que la cuenta bancaria.", "Importe 60 excede
 * saldo 50 de la CxC 15.", "La CxP 12, 13 aparece más de una vez en el pago.").
 * El usuario solo conoce el folio de la factura: se reescriben con el folio de
 * las líneas que se ENVIARON. Si algún id no está entre ellas, el mensaje queda
 * tal cual (no se adivina).
 */
export type DocumentIdLabel = "CxP" | "CxC";

const idsPattern = (label: DocumentIdLabel) =>
  new RegExp(`(\\b[Ll]as? )?\\b${label} (\\d+(?:, \\d+)*)\\b( aparece\\b)?`, "g");

/** Id de la primera cuenta que nombra el mensaje (`CxP 12` → 12), o `null`. */
export const firstDocumentIdInMessage = (message: string, label: DocumentIdLabel): number | null => {
  const match = new RegExp(`\\b${label} (\\d+)\\b`).exec(message);
  return match ? Number(match[1]) : null;
};

/**
 * Reescribe `CxP 12` / `CxC 15` por el folio de su factura. Con varios ids
 * ("La CxP 12, 13 aparece") concuerda el plural ("Las facturas F-1, F-2
 * aparecen"). La primera letra queda en mayúscula si el mensaje empezaba con
 * la cuenta ("CxP 12 no encontrada." → "Factura F-1 no encontrada.").
 */
export const rewriteDocumentIds = (
  message: string,
  label: DocumentIdLabel,
  folioById: ReadonlyMap<number, string>,
): string => {
  const rewritten = message.replace(
    idsPattern(label),
    (match, article: string | undefined, rawIds: string, verb: string | undefined) => {
      const folios = rawIds.split(", ").map((id) => folioById.get(Number(id)));
      if (folios.some((folio) => !folio)) return match;
      const plural = folios.length > 1;
      const articleOut = article ? (plural ? `${article[0]}as ` : article) : "";
      const noun = plural ? "facturas" : "factura";
      const verbOut = verb ? (plural ? " aparecen" : verb) : "";
      return `${articleOut}${noun} ${folios.join(", ")}${verbOut}`;
    },
  );
  return rewritten.charAt(0).toUpperCase() + rewritten.slice(1);
};

/**
 * Aplica `rewriteDocumentIds` a todo lo que el formulario muestra de un error
 * ya normalizado: banner, errores de cabecera, de línea y el texto del toast.
 */
export const rewriteParsedDocumentIds = <E extends ParsedLineItemsError<string>>(
  parsed: E,
  label: DocumentIdLabel,
  folioById: ReadonlyMap<number, string>,
): E => {
  if (folioById.size === 0) return parsed;
  const rewrite = (message: string) => rewriteDocumentIds(message, label, folioById);
  const fieldErrors = Object.fromEntries(
    Object.entries(parsed.fieldErrors).map(([field, message]) => [
      field,
      typeof message === "string" ? rewrite(message) : message,
    ]),
  ) as E["fieldErrors"];
  const lineErrors = Object.fromEntries(
    Object.entries(parsed.lineErrors).map(([index, fields]) => [
      index,
      Object.fromEntries(Object.entries(fields).map(([field, message]) => [field, rewrite(message)])),
    ]),
  ) as E["lineErrors"];
  return {
    ...parsed,
    formError: parsed.formError === undefined ? undefined : rewrite(parsed.formError),
    fieldErrors,
    lineErrors,
    messages: parsed.messages.map(rewrite),
  };
};
