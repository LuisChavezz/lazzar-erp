import { expect, test } from "@playwright/test";
import type { DataTableVisibleColumn } from "@/src/components/DataTable";
import type { Quote } from "@/src/features/quotes/interfaces/quote.interface";
import { buildQuotesCsv } from "@/src/features/quotes/hooks/useQuoteCsvExport";
import { formatQuoteAmount } from "@/src/features/quotes/utils/formatQuoteAmount";
import { formatQuoteAmountOrDash } from "@/src/features/quotes/utils/quoteDetailsFormatters";

/**
 * Pruebas unitarias de EC-618 sobre las exportaciones del listado de
 * cotizaciones. Funciones puras: no abren navegador ni necesitan sesión.
 */

const quote = (overrides: Partial<Quote>): Quote =>
  ({
    id: 1,
    cliente_razon_social: "CLIENTE",
    importe_sin_iva: 0,
    moneda: null,
    moneda_codigo: null,
    ...overrides,
  }) as Quote;

const column = (id: string, header: string, accessorKey = id): DataTableVisibleColumn<Quote> => ({
  id,
  header,
  accessorKey,
});

const COLUMNS = [
  column("id", "Cotización"),
  column("importeSinIva", "Importe sin IVA", "importe_sin_iva"),
  column("cliente_razon_social", "Razón social"),
];

test.describe("CSV del listado de cotizaciones", () => {
  test("importes como número plano y una columna Moneda junto al importe", () => {
    const csv = buildQuotesCsv(
      [
        quote({ id: 239, importe_sin_iva: 1227, moneda_codigo: "USD" }),
        quote({ id: 240, importe_sin_iva: 1234567.5, moneda_codigo: "MXN" }),
        quote({ id: 235, importe_sin_iva: 0, moneda_codigo: null }),
      ],
      COLUMNS,
    );
    expect(csv.split("\n")).toEqual([
      "Cotización,Importe sin IVA,Moneda,Razón social",
      "239,1227.00,USD,CLIENTE",
      "240,1234567.50,MXN,CLIENTE",
      "235,0.00,,CLIENTE",
    ]);
  });

  test("un importe que no es número queda vacío, no en 0", () => {
    const csv = buildQuotesCsv(
      [quote({ id: 7, importe_sin_iva: Number.NaN, moneda_codigo: "MXN" })],
      COLUMNS,
    );
    expect(csv.split("\n")[1]).toBe("7,,MXN,CLIENTE");
  });

  test("sin columna de importe visible, la Moneda va al final", () => {
    const csv = buildQuotesCsv([quote({ id: 9, moneda_codigo: "USD" })], [COLUMNS[0], COLUMNS[2]]);
    expect(csv.split("\n")).toEqual(["Cotización,Razón social,Moneda", "9,CLIENTE,USD"]);
  });
});

test.describe("importe por fila", () => {
  const plain = (text: string) => text.replace(/[  ]/g, " ");

  test("en la moneda de la fila; sin moneda, sin símbolo; un 0 real es 0.00", () => {
    expect(plain(formatQuoteAmountOrDash(1227, "USD"))).toBe("USD 1,227.00");
    expect(plain(formatQuoteAmountOrDash("1423.32", "MXN"))).toBe("MXN 1,423.32");
    expect(plain(formatQuoteAmountOrDash(1227, null))).toBe("1,227.00");
    expect(plain(formatQuoteAmountOrDash(0, "MXN"))).toBe("MXN 0.00");
  });

  test("un importe ausente o malformado es \"-\", no 0.00", () => {
    for (const value of [null, undefined, "", "1,000.00", Number.NaN]) {
      expect(formatQuoteAmountOrDash(value, "MXN")).toBe("-");
    }
  });

  test("siempre 2 decimales, también en monedas con otros decimales ISO", () => {
    expect(plain(formatQuoteAmount(1234.5, "JPY"))).toBe("JPY 1,234.50");
    expect(plain(formatQuoteAmount(1234.5, "USD"))).toBe("USD 1,234.50");
  });
});
