import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { getCreditNoteColumns } from "@/src/features/credit-notes/components/CreditNoteColumns";
import { getDigitalStockColumns } from "@/src/features/digital-stock/components/DigitalStockColumns";
import { getInvoiceColumns } from "@/src/features/invoicing/components/InvoiceColumns";
import { buildOperationsOrderColumns } from "@/src/features/operations/components/OperationsOrderColumns";
import { getScheduledOrderColumns } from "@/src/features/operations/components/ScheduledOrderColumns";

/*
  EC-1070: a 1440px con el menú lateral contraído la tabla mide 1217px. Las
  columnas visibles de inicio de estas listas suman exactamente eso, así que no
  hay scroll horizontal; una columna nueva o un `size` mayor rompe esta prueba
  antes de que vuelva el scroll. Igual que en `cxc-list-filters.spec.ts` y
  `cxp-list-filters.spec.ts`.
*/

/** Ancho por defecto de TanStack para una columna sin `size`. */
const DEFAULT_COLUMN_SIZE = 150;
const TABLE_WIDTH_AT_1440 = 1217;

const visibleWidth = <T,>(columns: ColumnDef<T, never>[] | ColumnDef<T, unknown>[]) =>
  (columns as ColumnDef<T, unknown>[])
    .filter((c) => !c.meta?.hiddenByDefault)
    .reduce((sum, c) => sum + (c.size ?? DEFAULT_COLUMN_SIZE), 0);

const noop = () => {};

test.describe("las columnas visibles suman 1217px", () => {
  test("Facturación", () => {
    expect(visibleWidth(getInvoiceColumns())).toBe(TABLE_WIDTH_AT_1440);
  });

  test("Notas de crédito", () => {
    expect(visibleWidth(getCreditNoteColumns())).toBe(TABLE_WIDTH_AT_1440);
  });

  test("Stock digital, en Ventas y en Mesa de Control", () => {
    expect(visibleWidth(getDigitalStockColumns({ module: "sales" }))).toBe(TABLE_WIDTH_AT_1440);
    expect(visibleWidth(getDigitalStockColumns({ module: "operations" }))).toBe(TABLE_WIDTH_AT_1440);
  });

  test("Mesa de Control, con importes", () => {
    const columns = buildOperationsOrderColumns(
      { onProgramar: noop, onCancel: noop, onRetener: noop, onLiberar: noop },
      { showAmounts: true },
    );
    expect(visibleWidth(columns)).toBe(TABLE_WIDTH_AT_1440);
  });

  test("Pedidos programados, con importes y Fecha y Clasificación ocultas de inicio", () => {
    const columns = getScheduledOrderColumns({ showAmounts: true });
    expect(visibleWidth(columns)).toBe(TABLE_WIDTH_AT_1440);
    const hidden = columns.filter((c) => c.meta?.hiddenByDefault).map((c) => c.id);
    expect(hidden.sort()).toEqual(["clasificacion", "created_at"]);
  });
});
