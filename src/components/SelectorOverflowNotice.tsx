import type { SelectorOverflow } from "@/src/utils/fetchAllSelectorPages";

/** Texto del aviso: cuántos se cargaron de cuántos hay. */
export const getSelectorOverflowMessage = ({ loaded, total }: SelectorOverflow, noun: string) =>
  `Se muestran ${loaded.toLocaleString("es-MX")} de ${total.toLocaleString("es-MX")} ${noun}: la lista no los incluye a todos.`;

/**
 * Aviso bajo un `<select>` precargado con una sola página de un `selector/`
 * cuando el backend tiene más filas que las cargadas (`getSelectorOverflow`).
 * Sin desborde no pinta nada.
 */
export default function SelectorOverflowNotice({
  overflow,
  noun,
}: {
  overflow: SelectorOverflow | null;
  /** Plural de lo que lista el selector ("empleados activos", "puestos"). */
  noun: string;
}) {
  if (!overflow) return null;
  return (
    <p role="status" className="mt-1 ml-1 text-[11px] text-amber-600 dark:text-amber-400">
      {getSelectorOverflowMessage(overflow, noun)}
    </p>
  );
}
