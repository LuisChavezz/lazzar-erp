import type { ColumnDef } from "@tanstack/react-table";
import { formatMoneyValueOrDash, parseAmountOrNull } from "@/src/utils/formatCurrency";

type AmountValue = string | number | null | undefined;

interface AmountColumnOptions<T> {
  id: string;
  header: string;
  /** Importe crudo de la fila, como lo manda el backend. */
  getAmount: (row: T) => AmountValue;
  /** Código ISO de la moneda de la fila; vacío o `null` = desconocida, sin símbolo. */
  getCurrency: (row: T) => string | null | undefined;
  /** El importe principal de la fila (Total): en negritas y más ancho. */
  strong?: boolean;
}

/**
 * Compara dos importes como números. Uno ausente es el más bajo, por debajo
 * del cero y de los negativos: no es lo mismo que un importe en cero.
 */
export const compareAmounts = (a: AmountValue, b: AmountValue): number => {
  const amountA = parseAmountOrNull(a);
  const amountB = parseAmountOrNull(b);
  if (amountA === null || amountB === null) {
    return Number(amountA !== null) - Number(amountB !== null);
  }
  return amountA - amountB;
};

/**
 * Columna de importe de un listado: a la derecha, con los dígitos alineados,
 * en la moneda de SU fila y ordenada como número. Sin importe, "—" (nunca un
 * cero que no existe).
 *
 * El accessor es el importe como texto, y `""` si falta: con `null` en la
 * primera fila, TanStack sacaría la columna entera de la búsqueda global (ver
 * la nota de `getColumnCanGlobalFilter` en `DataTable`).
 */
export const amountColumn = <T,>({
  id,
  header,
  getAmount,
  getCurrency,
  strong = false,
}: AmountColumnOptions<T>): ColumnDef<T, string> => ({
  id,
  header,
  accessorFn: (row) => String(getAmount(row) ?? ""),
  size: strong ? 130 : 110,
  meta: { align: "right" },
  sortingFn: (rowA, rowB) => compareAmounts(getAmount(rowA.original), getAmount(rowB.original)),
  cell: ({ row }) => (
    <span
      className={`text-[13px] tabular-nums ${
        strong
          ? "font-semibold text-slate-800 dark:text-slate-100"
          : "text-slate-600 dark:text-slate-300"
      }`}
    >
      {formatMoneyValueOrDash(
        parseAmountOrNull(getAmount(row.original)),
        getCurrency(row.original) || null,
      )}
    </span>
  ),
});
