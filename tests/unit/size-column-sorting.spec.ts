import { expect, test } from "@playwright/test";
import {
  createTable,
  getCoreRowModel,
  getSortedRowModel,
  type ColumnDef,
  type SortingState,
} from "@tanstack/table-core";
import { getStockReportColumns } from "@/src/features/reports/components/StockReportColumns";
import { getRfidScanColumns } from "@/src/features/rfid-scanner/components/RfidScanColumns";
import { getColumns as getSizeColumns } from "@/src/features/sizes/components/SizeColumns";
import type { StockReportRow } from "@/src/features/stock/interfaces/stock-report.interface";
import type { RfidScan } from "@/src/features/rfid-scanner/interfaces/rfid-scanner.interface";
import type { Size } from "@/src/features/sizes/interfaces/size.interface";

/**
 * EC-1077 (revisión): al pulsar el encabezado "Talla" del reporte de
 * existencias, del monitor RFID y del catálogo de tallas, el orden es el del
 * catálogo de tallas (`sizeSortingFn`), no el alfabético de TanStack.
 */
const catalog: Size[] = ["2XCH", "XCH", "CH", "M", "G", "XG", "2XG", "28", "30", "29", "UNI"].map((nombre, i) => ({
  id: i + 1,
  nombre,
}));

/** Valores de `columnId` tras ordenar la tabla por esa columna. */
function sortedBy<T>(columns: ColumnDef<T, unknown>[], data: T[], columnId: string, desc = false): unknown[] {
  let sorting: SortingState = [{ id: columnId, desc }];
  const table = createTable<T>({
    columns,
    data,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    state: { sorting, columnPinning: {}, columnVisibility: {} },
    onStateChange: () => {},
    onSortingChange: (updater) => {
      sorting = typeof updater === "function" ? updater(sorting) : updater;
    },
    renderFallbackValue: null,
  });
  return table.getSortedRowModel().rows.map((row) => row.getValue(columnId));
}

const desordenadas = ["XG", "CH", "29", "2XG", "M", "28", "2XCH", "G", "XCH", "30"];
const canonicas = ["2XCH", "XCH", "CH", "M", "G", "XG", "2XG", "28", "30", "29"];

test("reporte de existencias: Talla ordena por el catálogo, no alfabéticamente", () => {
  const rows = desordenadas.map((talla) => ({ talla }) as StockReportRow);
  const columns = getStockReportColumns(catalog) as ColumnDef<StockReportRow, unknown>[];
  expect(sortedBy(columns, rows, "talla")).toEqual(canonicas);
  expect(sortedBy(columns, rows, "talla", true)).toEqual([...canonicas].reverse());
});

test("monitor RFID: Talla ordena por el catálogo y las lecturas sin talla quedan juntas", () => {
  const rows = [...desordenadas, null].map((talla) => ({ talla }) as RfidScan);
  const columns = getRfidScanColumns(catalog) as ColumnDef<RfidScan, unknown>[];
  expect(sortedBy(columns, rows, "talla")).toEqual([...canonicas, ""]);
});

test("catálogo de tallas: Nombre ordena por el propio catálogo", () => {
  const rows = desordenadas.map((nombre) => catalog.find((size) => size.nombre === nombre)!);
  const columns = getSizeColumns(() => {}, () => {}, { canEdit: false, canDelete: false }, catalog) as ColumnDef<
    Size,
    unknown
  >[];
  expect(sortedBy(columns, rows, "nombre")).toEqual(canonicas);
});
