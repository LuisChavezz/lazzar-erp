import type { SortingFn } from "@tanstack/react-table";
import type { Size } from "../interfaces/size.interface";
import { compareBySizeOrder, type SizeRef } from "./sizeOrder";

/**
 * `sortingFn` de una columna "Talla" de `DataTable`: al pulsar el encabezado
 * ordena de chica a grande por el catálogo de tallas, no alfabéticamente (el
 * `alphanumeric` por defecto de TanStack). El valor de la columna es el nombre
 * o el id de la talla. Lo que no está en el catálogo (vacío, sin match) empata
 * al final y TanStack conserva su orden previo.
 */
export function sizeSortingFn<TData>(catalog: readonly Pick<Size, "id" | "nombre">[]): SortingFn<TData> {
  const compare = compareBySizeOrder(catalog);
  return (rowA, rowB, columnId) =>
    compare(rowA.getValue<SizeRef>(columnId), rowB.getValue<SizeRef>(columnId));
}
