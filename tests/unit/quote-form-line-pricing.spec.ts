import { expect, test } from "@playwright/test";
import {
  buildEditSizesPayload,
  keepLoadedSizePricesForSameLine,
  resolveQuoteFormLinePricing,
  type PricedLine,
} from "@/src/features/quotes/utils/quoteFormLinePricing";
import {
  computeCarriedDiscountSubtotals,
  computeLineDiscountSubtotals,
} from "@/src/features/quotes/utils/quoteFormSubtotals";
import { normalizeItem } from "@/src/features/quotes/utils/quoteFormErrorTree";
import { mapQuoteDetalleToItem } from "@/src/features/quotes/utils/mapQuoteDetalleToItem";
import type { QuoteById, QuoteItem } from "@/src/features/quotes/interfaces/quote.interface";

/**
 * EC-1128: la edición de cotización devuelve los precios por talla que cargó
 * mientras el precio del renglón no cambie (nucleo-erp#1910), y el total que
 * se ve es el que guarda el servidor. Corren con `npm run test:unit`.
 */

type Size = { cantidad: number; loadedPrice?: number | null };

const line = (precio: number, tallas: Size[], loadedLinePrice?: number | null): PricedLine => ({
  cantidad: tallas.reduce((sum, size) => sum + size.cantidad, 0),
  precio,
  loadedLinePrice,
  tallas,
});

test.describe("resolveQuoteFormLinePricing", () => {
  test("precio del renglón sin cambiar y tallas con precios distintos: cada talla el suyo", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(100, [{ cantidad: 2, loadedPrice: 100 }, { cantidad: 3, loadedPrice: 120 }], 100),
    );
    expect(pricing.appliesLoadedPrices).toBe(true);
    expect(pricing.sizePrices).toEqual([100, 120]);
    expect(pricing.sizePricesToSend).toEqual(["100.00", "120.00"]);
    expect(pricing.amount).toBe(560);
    expect(pricing.range).toEqual({ min: 100, max: 120 });
    expect(pricing.hasMixedPrices).toBe(true);
    expect(pricing.sizePricesDifferFromLine).toBe(true);
  });

  test("todas las tallas a un mismo precio distinto del renglón: se avisa sin rango", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(10, [{ cantidad: 2, loadedPrice: 12 }, { cantidad: 1, loadedPrice: 12 }], 10),
    );
    expect(pricing.hasMixedPrices).toBe(false);
    expect(pricing.sizePricesDifferFromLine).toBe(true);
    expect(pricing.range).toEqual({ min: 12, max: 12 });
    expect(pricing.amount).toBe(36);
  });

  test("todas las tallas al precio del renglón: sin aviso", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(10, [{ cantidad: 2, loadedPrice: 10 }, { cantidad: 1, loadedPrice: 10 }], 10),
    );
    expect(pricing.sizePricesDifferFromLine).toBe(false);
  });

  test("precio del renglón cambiado: todas las tallas el nuevo y lo envían", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(110, [{ cantidad: 2, loadedPrice: 100 }, { cantidad: 3, loadedPrice: 120 }], 100),
    );
    expect(pricing.appliesLoadedPrices).toBe(false);
    expect(pricing.sizePrices).toEqual([110, 110]);
    expect(pricing.sizePricesToSend).toEqual(["110.00", "110.00"]);
    expect(pricing.amount).toBe(550);
    expect(pricing.hasMixedPrices).toBe(false);
    expect(pricing.sizePricesDifferFromLine).toBe(false);
  });

  test("precio cambiado y regresado al cargado: los precios por talla vuelven", () => {
    const tallas = [{ cantidad: 2, loadedPrice: 100 }, { cantidad: 3, loadedPrice: 120 }];
    expect(resolveQuoteFormLinePricing(line(150, tallas, 100)).amount).toBe(750);
    const back = resolveQuoteFormLinePricing(line(100, tallas, 100));
    expect(back.sizePricesToSend).toEqual(["100.00", "120.00"]);
    expect(back.amount).toBe(560);
  });

  test("el precio se compara como número: 100 y 100.004 son el mismo centavo", () => {
    const pricing = resolveQuoteFormLinePricing(line(100.004, [{ cantidad: 1, loadedPrice: 120 }], 100));
    expect(pricing.appliesLoadedPrices).toBe(true);
  });

  test("talla nueva: cuesta y envía lo del renglón; las cargadas conservan el suyo", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(100, [{ cantidad: 2, loadedPrice: 120 }, { cantidad: 1 }], 100),
    );
    expect(pricing.sizePrices).toEqual([120, 100]);
    expect(pricing.sizePricesToSend).toEqual(["120.00", "100.00"]);
    expect(pricing.amount).toBe(340);
  });

  test("talla cargada sin precio: cuesta y envía lo del renglón", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(100, [{ cantidad: 2, loadedPrice: null }, { cantidad: 1, loadedPrice: 90 }], 100),
    );
    expect(pricing.sizePrices).toEqual([100, 90]);
    expect(pricing.sizePricesToSend).toEqual(["100.00", "90.00"]);
    expect(pricing.amount).toBe(290);
  });

  test("recompra: renglón en 10.00 con tallas en 12.00 y 15.00", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(10, [{ cantidad: 1, loadedPrice: 12 }, { cantidad: 1, loadedPrice: 15 }], 10),
    );
    expect(pricing.sizePrices).toEqual([12, 15]);
    expect(pricing.sizePricesToSend).toEqual(["12.00", "15.00"]);
    expect(pricing.amount).toBe(27);
    expect(pricing.range).toEqual({ min: 12, max: 15 });
    // Cambiar el precio del renglón aplana: 2 × 11.
    expect(resolveQuoteFormLinePricing(line(11, [{ cantidad: 1, loadedPrice: 12 }, { cantidad: 1, loadedPrice: 15 }], 10)).amount).toBe(22);
  });

  test("importe en centavos: sin residuo de punto flotante", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(19.99, [{ cantidad: 7, loadedPrice: 19.99 }, { cantidad: 3, loadedPrice: 0.1 }], 19.99),
    );
    expect(pricing.amount).toBe(140.23);
  });

  test("partida sin precios cargados (alta, Mesa de Control): cantidad × precio, igual que antes", () => {
    for (const [cantidad, precio] of [[3, 0.1], [7, 19.99], [12, 145.7], [2, 10.125]] as const) {
      const pricing = resolveQuoteFormLinePricing({
        cantidad,
        precio,
        tallas: [{ cantidad }],
      });
      expect(pricing.appliesLoadedPrices).toBe(false);
      expect(pricing.amount).toBe(cantidad * precio);
      expect(pricing.sizePricesToSend).toEqual([precio.toFixed(2)]);
      expect(pricing.hasMixedPrices).toBe(false);
      expect(pricing.sizePricesDifferFromLine).toBe(false);
    }
  });

  test("siempre envía un precio por talla, nunca null ni omitido", () => {
    const pricing = resolveQuoteFormLinePricing(
      line(100, [{ cantidad: 1, loadedPrice: null }, { cantidad: 1, loadedPrice: undefined }, { cantidad: 1, loadedPrice: 100 }], 100),
    );
    expect(pricing.sizePricesToSend).not.toContain(null);
    expect(pricing.sizePricesToSend).not.toContain(undefined);
    expect(pricing.sizePricesToSend).toEqual(["100.00", "100.00", "100.00"]);
  });

  test("talla quitada y vuelta a agregar con el renglón sin cambiar: envía el precio del renglón", () => {
    // M estaba a 120; se quitó y se volvió a agregar, así que ya no trae precio
    // cargado. Se envía el del renglón para que el servidor no recupere el 120.
    const pricing = resolveQuoteFormLinePricing(
      line(100, [{ cantidad: 2, loadedPrice: 90 }, { cantidad: 1 }], 100),
    );
    expect(pricing.sizePrices).toEqual([90, 100]);
    expect(pricing.sizePricesToSend).toEqual(["90.00", "100.00"]);
    expect(pricing.amount).toBe(280);
  });
});

test.describe("keepLoadedSizePricesForSameLine", () => {
  const loaded: PricedLine & { productoId: number; colorId?: number; producto_nombre_externo?: string } = {
    productoId: 5,
    colorId: 3,
    cantidad: 2,
    precio: 100,
    loadedLinePrice: 100,
    tallas: [{ cantidad: 2, loadedPrice: 120 }],
  };

  test("misma prenda: conserva los precios cargados", () => {
    expect(keepLoadedSizePricesForSameLine(loaded, { ...loaded, cantidad: 3 })).toEqual({ ...loaded, cantidad: 3 });
  });

  test("otro color, otro producto u otro nombre de muestra: los quita", () => {
    for (const next of [
      { ...loaded, colorId: 4 },
      { ...loaded, productoId: 6 },
      { ...loaded, producto_nombre_externo: "Otra" },
    ]) {
      const kept = keepLoadedSizePricesForSameLine(loaded, next);
      expect(kept.loadedLinePrice).toBeUndefined();
      expect(kept.tallas?.[0]?.loadedPrice).toBeUndefined();
      expect(resolveQuoteFormLinePricing(kept).amount).toBe(200);
    }
  });

  test("color asignado a una partida que no tenía: los quita", () => {
    const sinColor: typeof loaded = { ...loaded, colorId: undefined };
    expect(keepLoadedSizePricesForSameLine(sinColor, { ...sinColor, colorId: 3 }).loadedLinePrice).toBeUndefined();
  });
});

test.describe("Totales del formulario con precios por talla", () => {
  const item = (pricedLine: PricedLine) =>
    normalizeItem({ ...pricedLine, descuento: 0, importe: 0 } as unknown as QuoteItem);

  test("sin descuento fantasma: el bruto y el importe usan los precios por talla", () => {
    const items = [item(line(10, [{ cantidad: 1, loadedPrice: 12 }, { cantidad: 1, loadedPrice: 15 }], 10))];
    expect(items[0]?.importe).toBe(27);
    expect(computeCarriedDiscountSubtotals(items, 0)).toEqual({
      subtotal: 27,
      descuentoTotal: 0,
      baseSubtotal: 27,
    });
    expect(computeCarriedDiscountSubtotals(items, 5)).toEqual({
      subtotal: 27,
      descuentoTotal: 5,
      baseSubtotal: 22,
    });
  });

  test("Mesa de Control y alta (sin precios cargados): mismos números que cantidad × precio", () => {
    const plain = [item({ cantidad: 3, precio: 0.1 }), item({ cantidad: 7, precio: 19.99 })];
    const expectedGross = 3 * 0.1 + 7 * 19.99;
    expect(computeCarriedDiscountSubtotals(plain, 0).subtotal).toBe(expectedGross);
    expect(computeLineDiscountSubtotals(plain).subtotal).toBe(expectedGross);
  });
});

test.describe("mapQuoteDetalleToItem con precios por talla", () => {
  const talla = (id: number, cantidad: number, precio: string | null) =>
    ({ talla: id, talla_nombre: `T${id}`, cantidad, precio_unitario: precio }) as unknown as QuoteById["detalles"][number]["tallas"][number];

  test("carga el precio del renglón y el de cada talla, y el importe con ellos", () => {
    const mapped = mapQuoteDetalleToItem({
      producto: 7,
      producto_nombre: "Camisa",
      precio_unitario: "10.00",
      color: 2,
      tallas: [talla(1, 1, "12.00"), talla(2, 1, "15.00"), talla(3, 2, null)],
    } as unknown as QuoteById["detalles"][number]);
    expect(mapped.precio).toBe(10);
    expect(mapped.loadedLinePrice).toBe(10);
    expect(mapped.tallas?.map((t) => t.loadedPrice)).toEqual([12, 15, null]);
    expect(mapped.importe).toBe(47);
  });
});

test.describe("buildEditSizesPayload", () => {
  const config = { lleva_bordado: false, corte_manga_config: null };
  const payloadLine = (precio: number, tallas: { tallaId: number; cantidad: number; loadedPrice?: number | null }[]) => ({
    cantidad: tallas.reduce((sum, size) => sum + size.cantidad, 0),
    precio,
    loadedLinePrice: 100,
    tallas,
  });

  test("cada talla lleva su precio efectivo, alineado con `tallas`, y la configuración", () => {
    const sizes = buildEditSizesPayload(
      payloadLine(100, [
        { tallaId: 2, cantidad: 2, loadedPrice: 120 },
        { tallaId: 3, cantidad: 1 },
        { tallaId: 4, cantidad: 3, loadedPrice: null },
      ]),
      config,
    );
    expect(sizes).toEqual([
      { talla: 2, cantidad: 2, precio_unitario: "120.00", ...config },
      { talla: 3, cantidad: 1, precio_unitario: "100.00", ...config },
      { talla: 4, cantidad: 3, precio_unitario: "100.00", ...config },
    ]);
  });

  test("reordenadas o filtradas, cada talla conserva SU precio", () => {
    const tallas = [
      { tallaId: 2, cantidad: 2, loadedPrice: 120 },
      { tallaId: 3, cantidad: 1, loadedPrice: 90 },
      { tallaId: 4, cantidad: 3, loadedPrice: 150 },
    ];
    const reordered = buildEditSizesPayload(payloadLine(100, [...tallas].reverse()), config);
    expect(reordered.map((s) => [s.talla, s.precio_unitario])).toEqual([
      [4, "150.00"],
      [3, "90.00"],
      [2, "120.00"],
    ]);
    const filtered = buildEditSizesPayload(payloadLine(100, tallas.filter((t) => t.tallaId !== 3)), config);
    expect(filtered.map((s) => [s.talla, s.precio_unitario])).toEqual([
      [2, "120.00"],
      [4, "150.00"],
    ]);
  });

  test("precio del renglón cambiado: todas con el del renglón; nunca null ni omitido", () => {
    const sizes = buildEditSizesPayload(
      payloadLine(110, [{ tallaId: 2, cantidad: 2, loadedPrice: 120 }, { tallaId: 3, cantidad: 1 }]),
      config,
    );
    for (const size of sizes) {
      expect(size).toHaveProperty("precio_unitario");
      expect(size.precio_unitario).toBe("110.00");
    }
  });

  test("sin tallas: arreglo vacío", () => {
    expect(buildEditSizesPayload({ cantidad: 0, precio: 100, tallas: undefined }, config)).toEqual([]);
  });
});
