import { expect, test } from "@playwright/test";
import type { CellContext, ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { DataTableVisibleColumn } from "@/src/components/DataTable";
import { buildOperationsOrderColumns } from "@/src/features/operations/components/OperationsOrderColumns";
import { createSalesOrderColumns } from "@/src/features/orders/components/SalesOrderColumns";
import { getQuoteColumns } from "@/src/features/quotes/components/QuoteColumns";
import { buildQuotesCsv } from "@/src/features/quotes/hooks/useQuoteCsvExport";
import type { Quote } from "@/src/features/quotes/interfaces/quote.interface";
import { quotesPdfProps } from "@/src/features/quotes/utils/quoteListPdf";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1144: la columna «C.P.» de Mesa de Control › Pedidos, Mis pedidos y
 * Cotizaciones pinta `codigo_postal` (el de envío), y las exportaciones de
 * Cotizaciones lo llevan. Un valor nulo, vacío o en blanco es «—».
 */

const BLANK_VALUES = [null, "", "   "];

const cpColumn = <TRow,>(columns: ColumnDef<TRow, unknown>[]) =>
  columns.find((column) => column.header === "C.P.") as ColumnDef<TRow, unknown> & {
    accessorFn?: (row: TRow, index: number) => unknown;
  };

const renderCp = <TRow,>(columns: ColumnDef<TRow, unknown>[], codigo_postal: string | null) => {
  const column = cpColumn(columns);
  const original = { codigo_postal, cliente_codigo_postal: "99999" } as TRow;
  const cell = column.cell as (context: CellContext<TRow, unknown>) => ReactNode;
  const context = { row: { original }, getValue: () => column.accessorFn?.(original, 0) };
  return renderToStaticMarkup(
    toReactElement(cell(context as unknown as CellContext<TRow, unknown>)) as never,
  );
};

const text = (html: string) => html.replace(/<[^>]+>/g, "");

const mesaColumns = () =>
  buildOperationsOrderColumns(
    { onProgramar: () => {}, onCancel: () => {}, onRetener: () => {}, onLiberar: () => {} },
    { showAmounts: false },
  );

const LISTS: [string, (value: string | null) => string][] = [
  ["Mesa de Control › Pedidos", (value) => renderCp(mesaColumns(), value)],
  ["Mis pedidos", (value) => renderCp(createSalesOrderColumns({ from: "sales", showAmounts: false }), value)],
  ["Cotizaciones", (value) => renderCp(getQuoteColumns(), value)],
];

for (const [name, render] of LISTS) {
  test(`${name}: pinta el C.P. de envío y «—» si falta o está en blanco`, () => {
    expect(text(render("01234"))).toBe("01234");
    for (const value of BLANK_VALUES) expect(text(render(value))).toBe("—");
  });
}

test("Mesa de Control: un valor largo se trunca y queda completo en el title", () => {
  const html = renderCp(mesaColumns(), "CP 64000 X");
  expect(html).toContain("truncate");
  expect(html).toContain('title="CP 64000 X"');
  expect(renderCp(mesaColumns(), "  ")).not.toContain("title=");
});

test("Cotizaciones: el CSV lleva el C.P. como texto para Excel y el PDF, tal cual", () => {
  const { id, accessorFn } = cpColumn(getQuoteColumns());
  const columns: DataTableVisibleColumn<Quote>[] = [{ id: id ?? "", header: "C.P.", accessorFn }];
  const quotes = ["06500", "64000", ...BLANK_VALUES].map(
    (codigo_postal, index) => ({ id: index + 1, codigo_postal, moneda_codigo: "MXN" }) as Quote,
  );

  expect(buildQuotesCsv(quotes, columns).split("\n")).toEqual([
    "C.P.,Moneda",
    // `="06500"` con las comillas escapadas del CSV: Excel conserva el cero.
    '"=""06500""",MXN',
    '"=""64000""",MXN',
    "—,MXN",
    "—,MXN",
    "—,MXN",
  ]);
  expect(quotesPdfProps(quotes, columns, new Date("2026-12-18T18:00:00Z")).rows).toEqual([
    ["06500"], ["64000"], ["—"], ["—"], ["—"],
  ]);
});
