import type { CobroPosibleDuplicado } from "../interfaces/collection.interface";
import { cobroLabel } from "./collection.utils";

const listFormat = new Intl.ListFormat("es", { type: "conjunction" });

/**
 * Aviso de que el cobro recién registrado se parece a otros (EC-1162), o `null`
 * si no hay ninguno. Uno solo aunque sean varios. El cobro YA se guardó: el
 * texto no dice que falló ni que falte confirmar algo. No da un total: el
 * backend manda cinco como máximo.
 */
export const cobroDuplicatesNotice = (
  duplicates: readonly CobroPosibleDuplicado[] | undefined,
): string | null => {
  if (!duplicates?.length) return null;
  const labels = duplicates.map(cobroLabel);
  const target = labels.length === 1 ? `al ${labels[0]}` : `a otros: ${listFormat.format(labels)}`;
  return `Este cobro se parece ${target}. Coinciden la cuenta, la referencia y el importe.`;
};
