import { expect, test } from "@playwright/test";
import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteFormSubtotalRows } from "@/src/features/quotes/components/QuoteFormSubtotalRows";
import { QuoteDetailsView } from "@/src/features/quotes/components/QuoteDetails";
import { currenciesQueryOptions } from "@/src/features/currency/hooks/useCurrencies";
import { toReactElement } from "./support/pwJsx";
import {
  computeCarriedDiscountSubtotals,
  computeLineDiscountSubtotals,
  getCarriedDiscountAdjustment,
} from "@/src/features/quotes/utils/quoteFormSubtotals";
import { normalizeItem } from "@/src/features/quotes/utils/quoteFormErrorTree";
import type { QuoteItem } from "@/src/features/quotes/interfaces/quote.interface";

/**
 * EC-1085: los formularios de cotización y el de Mesa de Control envían un
 * `subtotal` BRUTO (la convención del servidor desde EC-1084) y restan el
 * descuento una sola vez, antes del IVA. El `gran_total` no cambia.
 * Corren con `npm run test:unit`.
 */

const IVA = 16;

/** IVA y total con la expresión que usan los tres hooks sobre una base. */
const totalsFrom = (base: number, extras: number) => {
  const iva = Number(((base + extras) * (IVA / 100)).toFixed(2));
  return { iva, granTotal: Number((base + extras + iva).toFixed(2)) };
};

const item = (cantidad: number, precio: number, descuento = 0) =>
  normalizeItem({ cantidad, precio, descuento, importe: 0 } as unknown as QuoteItem);

/** Precios con centavos que en binario no son exactos (0.1, 0.7, 19.99…). */
const ITEMS = [item(3, 0.1), item(7, 19.99), item(12, 145.7), item(1, 1234.56), item(5, 33.33)];
const EXTRAS = 50 + 10 + 2 * 15; // flete + seguros + servicios extra

test.describe("Alta de cotización (computeLineDiscountSubtotals)", () => {
  test("subtotal bruto; el gran_total es el de antes de EC-1085", () => {
    // Antes: subtotal = Σ importe (neto) y el total salía de él.
    const legacySubtotal = ITEMS.reduce((sum, i) => sum + i.importe, 0);
    const { subtotal, descuentoTotal, baseSubtotal } = computeLineDiscountSubtotals(ITEMS);

    expect(Number(subtotal.toFixed(2))).toBe(Number(legacySubtotal.toFixed(2)));
    // Residuo de punto flotante (±1e-16): el payload lo manda como "0.00", como antes.
    expect(descuentoTotal).toBeCloseTo(0, 10);
    expect(baseSubtotal).toBe(legacySubtotal);
    expect(totalsFrom(baseSubtotal, EXTRAS)).toEqual(totalsFrom(legacySubtotal, EXTRAS));
  });

  test("con descuento por partida: el subtotal ya no viene neto y el total no cambia", () => {
    const items = [item(10, 100, 10), item(2, 50)]; // 1000 − 10 % + 100
    const legacySubtotal = items.reduce((sum, i) => sum + i.importe, 0); // 1000 neto
    const { subtotal, descuentoTotal, baseSubtotal } = computeLineDiscountSubtotals(items);

    expect(subtotal).toBe(1100);
    expect(descuentoTotal).toBe(100);
    // Lo que se pinta: Subtotal 1100 − Descuento 100, una sola resta.
    expect(subtotal - descuentoTotal).toBe(1000);
    expect(totalsFrom(baseSubtotal, EXTRAS)).toEqual(totalsFrom(legacySubtotal, EXTRAS));
    // El servidor: (bruto − descuento + cargos) × 1.16, a centavos.
    expect(totalsFrom(baseSubtotal, EXTRAS).granTotal).toBe(Math.round((1100 - 100 + EXTRAS) * 116) / 100);
  });
});

test.describe("Edición (computeCarriedDiscountSubtotals)", () => {
  test("conserva el descuento_global guardado aunque las partidas carguen con descuento 0", () => {
    const items = [item(2, 100), item(1, 120)]; // 320 bruto
    const { subtotal, descuentoTotal, baseSubtotal } = computeCarriedDiscountSubtotals(items, 20);

    expect(subtotal).toBe(320);
    expect(descuentoTotal).toBe(20);
    expect(baseSubtotal).toBe(300);
    // El gran_total del servidor para esa cotización: (320 − 20 + cargos) × 1.16.
    expect(totalsFrom(baseSubtotal, EXTRAS).granTotal).toBe(452.4);
  });

  test("sin descuento guardado, el gran_total es el de antes (edición de cotización)", () => {
    // Antes: subtotal = Σ importe y descuento = Σ (bruto − importe) ≈ 0.
    const legacySubtotal = ITEMS.reduce((sum, i) => sum + i.importe, 0);
    const { baseSubtotal, descuentoTotal } = computeCarriedDiscountSubtotals(ITEMS, 0);

    expect(descuentoTotal).toBe(0);
    expect(totalsFrom(baseSubtotal, EXTRAS)).toEqual(totalsFrom(legacySubtotal, EXTRAS));
  });

  test("Mesa de Control: misma base que el subtotal neto de antes, con y sin descuento", () => {
    for (const stored of [0, 20, 1234.5]) {
      // Antes `computeSubtotales` devolvía `subtotal = bruto − descuento` y el
      // total salía de ese subtotal neto.
      const raw = ITEMS.reduce((sum, i) => sum + i.cantidad * i.precio, 0);
      const legacyNet = raw - Math.min(Math.max(0, stored), raw);
      const { subtotal, baseSubtotal } = computeCarriedDiscountSubtotals(ITEMS, stored);

      expect(subtotal).toBe(raw);
      expect(totalsFrom(baseSubtotal, EXTRAS)).toEqual(totalsFrom(legacyNet, EXTRAS));
    }
  });

  test("un residuo negativo de punto flotante no manda un descuento negativo", () => {
    const { descuentoTotal } = computeCarriedDiscountSubtotals([item(3, 0.1)], 0);
    expect(descuentoTotal.toFixed(2)).toBe("0.00");
  });

  test("al borrar partidas por debajo del descuento, la base no queda negativa", () => {
    const { subtotal, descuentoTotal, baseSubtotal } = computeCarriedDiscountSubtotals([item(1, 10)], 20);
    expect([subtotal, descuentoTotal, baseSubtotal]).toEqual([10, 10, 0]);
  });
});

test.describe("Aviso del recorte (getCarriedDiscountAdjustment, EC-1135)", () => {
  test("sin recorte no hay aviso", () => {
    expect(getCarriedDiscountAdjustment([item(2, 100), item(1, 120)], 20)).toBeNull();
    expect(getCarriedDiscountAdjustment(ITEMS, 0)).toBeNull();
  });

  test("un residuo de punto flotante no cuenta como ajuste", () => {
    expect(getCarriedDiscountAdjustment([item(3, 0.1)], 0)).toBeNull();
    expect(getCarriedDiscountAdjustment([item(7, 19.99), item(12, 145.7)], 12.34)).toBeNull();
  });

  test("descuento guardado mayor que el bruto: del guardado al bruto", () => {
    expect(getCarriedDiscountAdjustment([item(1, 10)], 20)).toEqual({ from: 20, to: 10 });
    expect(getCarriedDiscountAdjustment([item(3, 0.1)], 1.5)).toEqual({ from: 1.5, to: 0.3 });
    // Sin partidas el bruto es 0: todo el descuento se va.
    expect(getCarriedDiscountAdjustment([], 45.5)).toEqual({ from: 45.5, to: 0 });
  });

  test("descuento guardado negativo: se ajusta a 0", () => {
    expect(getCarriedDiscountAdjustment([item(1, 10)], -5)).toEqual({ from: -5, to: 0 });
  });

  test("el ajuste es justo el que aplica computeCarriedDiscountSubtotals", () => {
    const items = [item(2, 33.33)];
    const ajuste = getCarriedDiscountAdjustment(items, 100);
    const { descuentoTotal } = computeCarriedDiscountSubtotals(items, 100);
    expect(ajuste?.to).toBe(Number(descuentoTotal.toFixed(2)));
  });
});

// ─── Render (EC-1085) ─────────────────────────────────────────────────────────

/** Texto visible del HTML, con espacios normalizados. */
const visibleText = (html: string) =>
  html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

const render = (element: ReactElement, client = new QueryClient()) =>
  visibleText(
    renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client },
        createElement(
          SessionProvider,
          {
            session: { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } },
          } as unknown as Parameters<typeof SessionProvider>[0],
          toReactElement(element),
        ),
      ),
    ),
  );

test.describe("Resumen de QuoteForm (QuoteFormSubtotalRows)", () => {
  test("subtotal bruto y el descuento arrastrado restado una sola vez", () => {
    // Edición con descuento guardado de 20 sobre partidas de 320 brutas.
    const { subtotal, descuentoTotal } = computeCarriedDiscountSubtotals([item(2, 100), item(1, 120)], 20);
    const text = render(QuoteFormSubtotalRows({ subtotal, descuentoTotal, monedaCodigo: "MXN" }));

    expect(text).toBe("Subtotal MXN 320.00 Descuento global -MXN 20.00");
    // Nunca el subtotal neto (300): eso era la doble resta.
    expect(text).not.toContain("300.00");
  });

  test("sin descuento no hay renglón de descuento", () => {
    const { subtotal, descuentoTotal } = computeLineDiscountSubtotals([item(3, 0.1), item(2, 100)]);
    const text = render(QuoteFormSubtotalRows({ subtotal, descuentoTotal, monedaCodigo: "MXN" }));

    expect(text).toBe("Subtotal MXN 200.30");
  });
});

test.describe("Importes de QuoteDetails", () => {
  const quote = {
    id: 1085,
    estatus: 1,
    estatus_label: "Borrador",
    recompra: false,
    moneda: 1,
    cliente: 5,
    cliente_razon_social: "EMPRESA",
    cliente_nombre: "Ana",
    created_at: "2026-12-10T10:00:00Z",
    autorizada_at: null,
    motivo_rechazo: null,
    vendedor_autoriza: true,
    monto: "0.00",
    forma_pago: "03",
    metodo_pago: "PPD",
    uso_cfdi: "G03",
    oc: "",
    iva: 16,
    subtotal: "9490.00",
    descuento_global: "490.00",
    flete: "350.00",
    seguros: "0.00",
    envio: "0.00",
    anticipo: "0.00",
    importe_sin_iva: 9650,
    importe_iva: "1544.00",
    gran_total: "11194.00",
    servicios_extras: [{ id: 1, nombre: "Empaque", monto: "150.00", cantidad: 2 }],
    detalles: [],
  } as never;

  test("el desglose del servidor, en el orden de su cuenta", () => {
    const client = new QueryClient();
    client.setQueryData(currenciesQueryOptions().queryKey, [{ id: 1, codigo_iso: "MXN", nombre: "Peso" }] as never);
    // Como elemento (no llamando la función): sus hooks corren dentro de React.
    const element = { __pw_type: "jsx", type: QuoteDetailsView, props: { quote } } as unknown as ReactElement;
    const text = render(element, client);
    const start = text.indexOf("Importes");

    expect(text.slice(start)).toContain(
      [
        "Importes",
        "Subtotal MXN 9,490.00",
        "Descuento global -MXN 490.00",
        "Servicios extra MXN 300.00",
        "Flete MXN 350.00",
        "Importe sin IVA MXN 9,650.00",
        "IVA (16%) MXN 1,544.00",
        "Anticipo MXN 0.00",
        "Total MXN 11,194.00",
      ].join(" "),
    );
  });
});
