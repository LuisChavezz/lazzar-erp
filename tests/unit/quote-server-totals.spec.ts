import { expect, test } from "@playwright/test";
import { Text } from "@react-pdf/renderer";
import { render, toPlainText } from "@react-email/render";
import QuoteEmail from "@/src/emails/QuoteEmail";
import type { QuoteById } from "@/src/features/quotes/interfaces/quote.interface";
import { quoteEmailRenderInputs } from "@/src/features/quotes/utils/quoteEmailRenderInputs";
import { buildQuotePdfModel } from "@/src/features/quotes/utils/quotePdfTemplateHelpers";
import {
  buildQuoteTotalsRows,
  formatQuoteLinePrice,
  formatQuoteTotalsRow,
  getQuoteLineAmount,
  getQuoteLinePriceRange,
  getQuoteSizeAmount,
  getQuoteSizePrice,
} from "@/src/features/quotes/utils/quoteServerTotals";
import { createQuoteAmountFormatter } from "@/src/features/quotes/utils/quoteDetailsFormatters";
import { QuotePdfDocument } from "@/src/pdfs/QuotePdfDocument";
import { elementsOf } from "./support/pdfElementTree";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1085: el PDF y el correo de la cotización pintan los importes que guardó
 * el servidor (nucleo-erp#1835, EC-1084) en vez de recalcular subtotal e IVA.
 * Corren con `npm run test:unit`.
 */

const talla = (patch: Record<string, unknown>) => ({
  id: 1,
  sku: "SKU-1",
  talla_nombre: "M",
  cantidad: 1,
  precio_unitario: "100.00",
  subtotal_talla: "100.00",
  lleva_bordado: false,
  bordado_config: null,
  lleva_reflejante: false,
  reflejante_config: [],
  lleva_corte_manga: false,
  ...patch,
});

/**
 * Cotización nacida de una recompra: precios por talla distintos del renglón
 * (CH 100, G 120), con descuento, flete, seguros y un servicio extra.
 *
 * subtotal = 2×100 + 1×120 = 320; base = 320 − 20 + 2×15 + 50 + 10 = 390;
 * IVA 16% = 62.40; total = 452.40.
 */
const QUOTE = {
  id: 1085,
  cliente: 5,
  cliente_razon_social: "EMPRESA",
  cliente_nombre: "Ana",
  estatus_label: "Borrador",
  created_at: "2026-12-10T10:00:00Z",
  iva: 16,
  subtotal: "320.00",
  descuento_global: "20.00",
  flete: "50.00",
  seguros: "10.00",
  anticipo: "0.00",
  importe_sin_iva: 390,
  importe_iva: "62.40",
  gran_total: "452.40",
  servicios_extras: [{ id: 1, nombre: "Empaque", monto: "15.00", cantidad: 2 }],
  detalles: [
    {
      id: 1,
      producto: 10,
      producto_nombre: "PLAYERA",
      precio_unitario: "100.00",
      subtotal_linea: "320.00",
      tallas: [
        talla({ id: 1, talla_nombre: "CH", cantidad: 2, precio_unitario: "100.00", subtotal_talla: "200.00" }),
        talla({ id: 2, talla_nombre: "G", cantidad: 1, precio_unitario: "120.00", subtotal_talla: "120.00" }),
      ],
    },
  ],
} as unknown as QuoteById;

test.describe("Importe del renglón (getQuoteLineAmount)", () => {
  const line = QUOTE.detalles[0];

  test("lee subtotal_linea, que respeta el precio de cada talla", () => {
    // El cálculo viejo (precio del renglón × piezas) daba 300.
    expect(getQuoteLineAmount(line)).toBe(320);
  });

  test("renglón viejo con subtotal_linea en 0: suma subtotal_talla", () => {
    expect(getQuoteLineAmount({ ...line, subtotal_linea: "0.00" })).toBe(320);
  });

  test("renglón viejo con todo en 0: cantidad × (precio de la talla ?? precio del renglón)", () => {
    const legacy = {
      ...line,
      subtotal_linea: "0.00",
      tallas: [
        { ...line.tallas[0], subtotal_talla: "0.00" },
        { ...line.tallas[1], subtotal_talla: "0.00", precio_unitario: null },
      ],
    };
    // 2 × 100 (su precio) + 1 × 100 (sin precio propio: el del renglón).
    expect(getQuoteLineAmount(legacy as never)).toBe(300);
  });

  test("detalle de solo lectura: talla sin precio propio cuenta con el del renglón (no se oculta)", () => {
    // subtotal_linea guardado por el servidor con el precio del renglón.
    expect(
      getQuoteLineAmount({
        precio_unitario: "100.00",
        subtotal_linea: "300.00",
        tallas: [{ cantidad: 3, precio_unitario: null, subtotal_talla: "300.00" }],
      }),
    ).toBe(300);
  });

  test("sin precio en ninguna parte, el renglón vale 0", () => {
    expect(
      getQuoteLineAmount({
        precio_unitario: "0.00",
        subtotal_linea: "0.00",
        tallas: [{ cantidad: 3, precio_unitario: null, subtotal_talla: "0.00" }],
      }),
    ).toBe(0);
  });
});

test.describe("Bloque de totales (buildQuoteTotalsRows)", () => {
  test("todos los montos salen del servidor, en el orden de su cuenta", () => {
    expect(buildQuoteTotalsRows(QUOTE)).toEqual([
      { key: "subtotal", label: "Subtotal", amount: "320.00" },
      { key: "descuento_global", label: "Descuento global", amount: "20.00", negative: true },
      { key: "servicios_extras", label: "Servicios extra", amount: 30 },
      { key: "flete", label: "Flete", amount: "50.00" },
      { key: "seguros", label: "Seguros", amount: "10.00" },
      { key: "importe_sin_iva", label: "Importe sin IVA", amount: 390 },
      { key: "importe_iva", label: "IVA (16%)", amount: "62.40" },
      { key: "gran_total", label: "Total", amount: "452.40" },
    ]);
  });

  test("descuento, servicios, flete y seguros en 0 no aparecen", () => {
    const keys = buildQuoteTotalsRows({
      ...QUOTE,
      descuento_global: "0.00",
      flete: "0.00",
      seguros: "0.00",
      servicios_extras: [],
    }).map((row) => row.key);
    expect(keys).toEqual(["subtotal", "importe_sin_iva", "importe_iva", "gran_total"]);
  });
});

/** Textos de los `Text` del documento, en orden. */
const pdfTexts = (quote: QuoteById) =>
  elementsOf(QuotePdfDocument({ quote, model: buildQuotePdfModel(quote, "MXN") }))
    .filter((element) => element.type === Text)
    .map((element) => [element.props.children].flat().join("").replace(/\s+/g, " "));

test.describe("PDF de la cotización", () => {
  test("importe del renglón y totales del servidor; IVA en importe, no sobre el subtotal", () => {
    const texts = pdfTexts(QUOTE);
    const start = texts.indexOf("Piezas totales");
    expect(texts.slice(start, start + 18)).toEqual([
      "Piezas totales", "3",
      "Subtotal", "MXN 320.00",
      "Descuento global", "-MXN 20.00",
      "Servicios extra", "MXN 30.00",
      "Flete", "MXN 50.00",
      "Seguros", "MXN 10.00",
      "Importe sin IVA", "MXN 390.00",
      "IVA (16%)", "MXN 62.40",
      "TOTAL", "MXN 452.40",
    ]);
    // La columna Subtotal del renglón: 320 (precio por talla), no 300.
    expect(texts).toContain("MXN 320.00");
    expect(texts).not.toContain("MXN 300.00");
  });

  test("con anticipo, se pinta antes del TOTAL", () => {
    const texts = pdfTexts({ ...QUOTE, anticipo: "100.00" } as QuoteById);
    const total = texts.indexOf("TOTAL");
    expect(texts.slice(total - 2, total + 2)).toEqual(["Anticipo", "MXN 100.00", "TOTAL", "MXN 452.40"]);
  });

  test("sin moneda conocida, sin símbolo", () => {
    const texts = elementsOf(QuotePdfDocument({ quote: QUOTE, model: buildQuotePdfModel(QUOTE, null) }))
      .filter((element) => element.type === Text)
      .map((element) => [element.props.children].flat().join(""));
    expect(texts).toContain("452.40");
    expect(texts.some((text) => text.includes("MXN"))).toBe(false);
  });
});

test.describe("Correo de la cotización", () => {
  test("el mismo desglose del servidor, con el IVA en importe", async () => {
    const html = await render(toReactElement(QuoteEmail({ quote: QUOTE, monedaCodigo: "MXN" })));
    const text = toPlainText(html).replace(/\s+/g, " ");
    // El texto plano junta las celdas de cada fila: etiqueta e importe sin espacio.
    expect(text).toContain(
      [
        "SubtotalMXN 320.00",
        "Descuento global-MXN 20.00",
        "Servicios extraMXN 30.00",
        "FleteMXN 50.00",
        "SegurosMXN 10.00",
        "Importe sin IVAMXN 390.00",
        "IVA (16%)MXN 62.40",
        "AnticipoMXN 0.00",
        "TotalMXN 452.40",
      ].join(""),
    );
  });

  test("la revisión previa al envío detecta un cambio en los montos del servidor", () => {
    const before = JSON.stringify(quoteEmailRenderInputs(QUOTE, "MXN"));
    for (const changed of [
      { ...QUOTE, importe_iva: "62.41" },
      { ...QUOTE, importe_sin_iva: 391 },
      { ...QUOTE, descuento_global: "21.00" },
      { ...QUOTE, flete: "51.00" },
      { ...QUOTE, seguros: "11.00" },
      { ...QUOTE, servicios_extras: [{ ...QUOTE.servicios_extras[0], cantidad: 3 }] },
      { ...QUOTE, subtotal: "321.00" },
      { ...QUOTE, detalles: [{ ...QUOTE.detalles[0], subtotal_linea: "321.00" }] },
    ]) {
      expect(JSON.stringify(quoteEmailRenderInputs(changed as QuoteById, "MXN"))).not.toBe(before);
    }
  });
});

test.describe("Precio u. del renglón (getQuoteLinePriceRange / formatQuoteLinePrice)", () => {
  const money = createQuoteAmountFormatter("MXN");
  const line = (precio: string, tallas: (string | null)[]) => ({
    precio_unitario: precio,
    tallas: tallas.map((p) => ({ cantidad: 1, precio_unitario: p })),
  });

  test("todas las tallas con el precio del renglón: un solo precio", () => {
    const shared = line("100.00", ["100.00", "100.00"]);
    expect(getQuoteLinePriceRange(shared)).toEqual({ min: 100, max: 100 });
    expect(formatQuoteLinePrice(shared, money).replace(/\s/g, " ")).toBe("MXN 100.00");
  });

  test("precios distintos por talla: el rango menor – mayor", () => {
    const mixed = line("100.00", ["120.00", "100.00", "110.50"]);
    expect(getQuoteLinePriceRange(mixed)).toEqual({ min: 100, max: 120 });
    expect(formatQuoteLinePrice(mixed, money).replace(/\s/g, " ")).toBe("MXN 100.00 – MXN 120.00");
  });

  test("una talla sin precio propio usa el del renglón", () => {
    expect(getQuoteLinePriceRange(line("100.00", [null, "120.00"]))).toEqual({ min: 100, max: 120 });
    expect(getQuoteLinePriceRange(line("100.00", [null, null]))).toEqual({ min: 100, max: 100 });
  });

  test("todas las tallas con un mismo precio distinto del renglón: ese precio", () => {
    expect(formatQuoteLinePrice(line("100.00", ["90.00", "90.00"]), money).replace(/\s/g, " ")).toBe(
      "MXN 90.00",
    );
  });

  test("el PDF pinta el rango junto al importe por talla", () => {
    const texts = pdfTexts(QUOTE);
    expect(texts).toContain("MXN 100.00 – MXN 120.00");
  });

  test("la revisión previa al envío detecta un cambio de precio por talla", () => {
    const line0 = QUOTE.detalles[0];
    const changed = {
      ...QUOTE,
      detalles: [{ ...line0, tallas: [line0.tallas[0], { ...line0.tallas[1], precio_unitario: "130.00" }] }],
    } as QuoteById;
    expect(JSON.stringify(quoteEmailRenderInputs(changed, "MXN"))).not.toBe(
      JSON.stringify(quoteEmailRenderInputs(QUOTE, "MXN")),
    );
  });
});

test.describe("Otros cargos y descuento negativo (buildQuoteTotalsRows)", () => {
  const money = createQuoteAmountFormatter("MXN");
  const text = (row: Parameters<typeof formatQuoteTotalsRow>[0]) =>
    formatQuoteTotalsRow(row, money).replace(/\s/g, " ");

  test("cargos sin regla: un renglón 'Otros cargos' con su suma, y el desglose cuadra", () => {
    // subtotal 1000 + envio 200 + serigrafia 50.50 = 1250.50 de base.
    const rows = buildQuoteTotalsRows({
      subtotal: "1000.00",
      descuento_global: "0.00",
      flete: "0.00",
      seguros: "0.00",
      envio: "200.00",
      programa_bordados: "0.00",
      bordado_pantalones_extras: "0.00",
      serigrafia: "50.50",
      reflejante: "0.00",
      importe_sin_iva: 1250.5,
      importe_iva: "200.08",
      gran_total: "1450.58",
      iva: 16,
      servicios_extras: [],
    });
    expect(rows.map((row) => row.key)).toEqual([
      "subtotal",
      "otros_cargos",
      "importe_sin_iva",
      "importe_iva",
      "gran_total",
    ]);
    const otros = rows.find((row) => row.key === "otros_cargos")!;
    expect(otros).toMatchObject({ label: "Otros cargos", amount: 250.5 });
    expect(1000 + Number(otros.amount)).toBe(1250.5);
  });

  test("sin otros cargos no hay renglón 'Otros cargos'", () => {
    const keys = buildQuoteTotalsRows({ ...QUOTE, envio: "0.00", ieps: "0.00" }).map((row) => row.key);
    expect(keys).not.toContain("otros_cargos");
  });

  test("ieps en su propio renglón 'IEPS', no en 'Otros cargos', y el desglose cuadra", () => {
    // subtotal 1000 + ieps 37.50 + envio 200 = 1237.50 de base (nucleo-erp#1838).
    const rows = buildQuoteTotalsRows({
      subtotal: "1000.00",
      descuento_global: "0.00",
      flete: "0.00",
      seguros: "0.00",
      ieps: "37.50",
      envio: "200.00",
      importe_sin_iva: 1237.5,
      importe_iva: "198.00",
      gran_total: "1435.50",
      iva: 16,
      servicios_extras: [],
    });
    expect(rows.map((row) => row.key)).toEqual([
      "subtotal",
      "ieps",
      "otros_cargos",
      "importe_sin_iva",
      "importe_iva",
      "gran_total",
    ]);
    const ieps = rows.find((row) => row.key === "ieps")!;
    const otros = rows.find((row) => row.key === "otros_cargos")!;
    expect(ieps).toMatchObject({ label: "IEPS", amount: "37.50" });
    expect(otros).toMatchObject({ amount: 200 });
    expect(1000 + Number(ieps.amount) + Number(otros.amount)).toBe(1237.5);
  });

  test("ieps en 0: sin renglón 'IEPS'", () => {
    const keys = buildQuoteTotalsRows({ ...QUOTE, ieps: "0.00" }).map((row) => row.key);
    expect(keys).not.toContain("ieps");
  });

  test("descuento positivo: se resta con '-'", () => {
    const row = buildQuoteTotalsRows(QUOTE).find((r) => r.key === "descuento_global")!;
    expect(text(row)).toBe("-MXN 20.00");
  });

  test("descuento negativo heredado: se muestra y suma con '+'", () => {
    const rows = buildQuoteTotalsRows({ ...QUOTE, descuento_global: "-10.00" });
    const row = rows.find((r) => r.key === "descuento_global");
    expect(row).toBeDefined();
    expect(text(row!)).toBe("+MXN 10.00");
  });
});

test.describe("Importe y precio por talla (getQuoteSizeAmount / getQuoteSizePrice)", () => {
  test("talla con precio_unitario null: usa el precio del renglón", () => {
    const talla = { cantidad: 3, precio_unitario: null, subtotal_talla: "0.00" };
    expect(getQuoteSizePrice(talla, "100.00")).toBe(100);
    expect(getQuoteSizeAmount(talla, "100.00")).toBe(300);
  });

  test("con subtotal_talla guardado: ese importe", () => {
    const talla = { cantidad: 2, precio_unitario: "120.00", subtotal_talla: "240.00" };
    expect(getQuoteSizePrice(talla, "100.00")).toBe(120);
    expect(getQuoteSizeAmount(talla, "100.00")).toBe(240);
  });
});
