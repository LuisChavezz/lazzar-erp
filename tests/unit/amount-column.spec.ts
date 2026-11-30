import { expect, test } from "@playwright/test";
import {
  createTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  type CellContext,
  type ColumnDef,
} from "@tanstack/react-table";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { amountColumn, compareAmounts } from "@/src/components/amountColumn";
import { parseAmountOrNull } from "@/src/utils/formatCurrency";
import { exportAmount } from "@/src/utils/listExport";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1002: columna de importe y su exportación. Un importe ausente no es cero:
 * "—" en la tabla, vacío en la exportación y el más bajo al ordenar.
 */

interface Row {
  id: string;
  total: string | number | null | undefined;
  moneda: string | null;
}

const row = (id: string, total: Row["total"], moneda: Row["moneda"] = "MXN"): Row => ({ id, total, moneda });

const column = (strong?: boolean) =>
  amountColumn<Row>({
    id: "total",
    header: "Total",
    getAmount: (r) => r.total,
    getCurrency: (r) => r.moneda,
    strong,
  });

const cellHtml = (value: Row, strong?: boolean) => {
  const cell = column(strong).cell as (context: CellContext<Row, string>) => ReactNode;
  return renderToStaticMarkup(
    toReactElement(cell({ row: { original: value } } as unknown as CellContext<Row, string>)),
  );
};
const cellText = (value: Row) =>
  cellHtml(value).replace(/<[^>]+>/g, "").replace(/ /g, " ");

/** Tabla real de TanStack: ids que deja ver con ese orden y esa búsqueda. */
const visibleIds = (rows: Row[], { desc, search = "" }: { desc?: boolean; search?: string }) => {
  const table = createTable<Row>({
    data: rows,
    columns: [column()] as ColumnDef<Row>[],
    state: {
      sorting: desc === undefined ? [] : [{ id: "total", desc }],
      globalFilter: search,
      columnFilters: [],
      columnPinning: { left: [], right: [] },
    },
    onStateChange: () => {},
    renderFallbackValue: null,
    globalFilterFn: "includesString",
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  return table.getSortedRowModel().rows.map((r) => r.original.id);
};

test.describe("parseAmountOrNull y exportAmount", () => {
  test("sin importe: null y celda vacía", () => {
    for (const value of [null, undefined, "", "  ", "abc", "1,234.50"]) {
      expect(parseAmountOrNull(value)).toBeNull();
      expect(exportAmount(value)).toBe("");
    }
  });

  test("un cero real sigue siendo cero", () => {
    for (const value of [0, "0", "0.00"]) {
      expect(parseAmountOrNull(value)).toBe(0);
      expect(exportAmount(value)).toBe("0");
    }
  });

  test("un importe sale como número en texto", () => {
    expect(exportAmount("1234.50")).toBe("1234.5");
    expect(exportAmount("-10.25")).toBe("-10.25");
    expect(exportAmount(99)).toBe("99");
  });
});

test.describe("amountColumn", () => {
  test("a la derecha, con el ancho de un importe normal o principal", () => {
    expect(column()).toMatchObject({ id: "total", header: "Total", size: 110, meta: { align: "right" } });
    expect(column(true).size).toBe(130);
    expect(cellHtml(row("a", "5"))).toContain("tabular-nums");
    expect(cellHtml(row("a", "5"))).not.toContain("font-semibold");
    expect(cellHtml(row("a", "5"), true)).toContain("font-semibold");
  });

  test("«—» sin importe; el cero se muestra", () => {
    for (const value of [null, undefined, ""]) expect(cellText(row("a", value))).toBe("—");
    expect(cellText(row("a", "0.00"))).toBe("$0.00");
    expect(cellText(row("a", "1234.5"))).toBe("$1,234.50");
  });

  test("usa la moneda de la fila y ningún símbolo si no se conoce", () => {
    expect(cellText(row("a", "10", "USD"))).toContain("USD");
    for (const moneda of [null, ""]) expect(cellText(row("a", "10", moneda))).toBe("10.00");
  });

  test("ordena como número: ausente < negativo < cero < positivo", () => {
    const rows = [row("mil", "1000"), row("nulo", null), row("nueve", "9"), row("cero", "0.00"), row("neg", "-5")];
    expect(visibleIds(rows, { desc: false })).toEqual(["nulo", "neg", "cero", "nueve", "mil"]);
    expect(visibleIds(rows, { desc: true })).toEqual(["mil", "nueve", "cero", "neg", "nulo"]);
  });

  test("dos importes ausentes empatan", () => {
    expect(compareAmounts(null, "")).toBe(0);
    expect(compareAmounts(null, "0")).toBeLessThan(0);
    expect(compareAmounts("0", undefined)).toBeGreaterThan(0);
  });

  test("con null en la primera fila, la búsqueda sigue encontrando los demás", () => {
    const rows = [row("nulo", null), row("buscado", "4321.00"), row("otro", "10.00")];
    expect(visibleIds(rows, { search: "4321" })).toEqual(["buscado"]);
  });
});
