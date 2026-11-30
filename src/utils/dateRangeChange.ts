/** Rango de fechas aplicado ("AAAA-MM-DD"); un extremo ausente no acota. */
export interface AppliedDateRange {
  from?: string;
  to?: string;
}

/**
 * Qué pasa al confirmar un extremo de un rango:
 * - `"ignored"`: se salió de un campo que ya estaba vacío; no cambió nada.
 * - `"inverted"`: la inicial quedaría después de la final; no se aplica.
 * - `"restored"`: es válido, pero ya es el valor aplicado; no hay qué escribir.
 * - `"applied"`: es válido y distinto; se aplica.
 */
export type DateRangeChange = "ignored" | "inverted" | "restored" | "applied";

/**
 * Evalúa confirmar `value` ("AAAA-MM-DD", o "" para quitarlo) en un extremo del
 * rango aplicado. Las fechas son texto "AAAA-MM-DD", que ordena igual que el
 * calendario. `"ignored"` existe porque `DateParamInput` confirma "" cada vez
 * que se sale de un campo vacío: eso no es un cambio del usuario.
 */
export const resolveDateRangeChange = (
  applied: AppliedDateRange,
  side: keyof AppliedDateRange,
  value: string,
): DateRangeChange => {
  const current = applied[side] ?? "";
  if (value === "" && current === "") return "ignored";
  const from = side === "from" ? value : (applied.from ?? "");
  const to = side === "to" ? value : (applied.to ?? "");
  if (from !== "" && to !== "" && from > to) return "inverted";
  return value === current ? "restored" : "applied";
};
