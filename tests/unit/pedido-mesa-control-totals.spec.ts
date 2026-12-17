import { expect, test } from "@playwright/test";
import { computePedidoMesaControlTotals } from "@/src/features/orders/utils/pedidoMesaControlTotals";
import { computeCarriedDiscountSubtotals } from "@/src/features/quotes/utils/quoteFormSubtotals";
import { normalizeItem } from "@/src/features/quotes/utils/quoteFormErrorTree";
import type { QuoteItem } from "@/src/features/quotes/interfaces/quote.interface";

/**
 * EC-1135: la vista previa del gran total en la edición de Mesa de Control da
 * lo mismo que `_recalcular_totales` de nucleo-erp#1915, IEPS incluido.
 * Corren con `npm run test:unit`.
 */

const IVA = 16;

/**
 * La cuenta del servidor en CENTAVOS enteros: `subtotal` = Σ cantidad × precio,
 * base = subtotal − descuento + servicios + cargos (con `ieps`), y
 * `gran_total` = base × (1 + iva/100) con un solo `ROUND_HALF_UP` al final.
 */
const backendGranTotal = ({
  lineas,
  descuento,
  servicios,
  cargos,
}: {
  lineas: Array<[cantidad: number, precio: number]>;
  descuento: number;
  servicios: Array<[monto: number, cantidad: number]>;
  cargos: number[];
}): number => {
  const cents = (value: number) => Math.round(value * 100);
  const subtotal = lineas.reduce((sum, [cantidad, precio]) => sum + cantidad * cents(precio), 0);
  const serviciosCents = servicios.reduce((sum, [monto, cantidad]) => sum + cents(monto) * cantidad, 0);
  const base =
    subtotal - cents(descuento) + serviciosCents + cargos.reduce((sum, cargo) => sum + cents(cargo), 0);
  const numerador = base * (100 + IVA);
  return Math.floor((numerador + 50) / 100) / 100;
};

const item = (cantidad: number, precio: number) =>
  normalizeItem({ cantidad, precio, descuento: 0, importe: 0 } as unknown as QuoteItem);

const previewGranTotal = ({
  lineas,
  descuento,
  servicios,
  flete,
  seguros,
  ieps,
  envio,
  programaBordados,
  bordadoPantalonesExtras,
  serigrafia,
  reflejante,
}: {
  lineas: Array<[number, number]>;
  descuento: number;
  servicios: Array<[number, number]>;
  flete: number;
  seguros: number;
  ieps: number;
  envio: number;
  programaBordados: number;
  bordadoPantalonesExtras: number;
  serigrafia: number;
  reflejante: number;
}) => {
  const { baseSubtotal } = computeCarriedDiscountSubtotals(
    lineas.map(([cantidad, precio]) => item(cantidad, precio)),
    descuento,
  );
  return computePedidoMesaControlTotals(
    baseSubtotal,
    {
      flete,
      seguros,
      ieps,
      envio,
      programaBordados,
      bordadoPantalonesExtras,
      serigrafia,
      reflejante,
      serviciosExtras: servicios.reduce((sum, [monto, cantidad]) => sum + monto * cantidad, 0),
    },
    IVA,
  );
};

test.describe("computePedidoMesaControlTotals", () => {
  test("con IEPS, servicios extra y todos los cargos da el gran_total del servidor", () => {
    const caso = {
      lineas: [
        [3, 0.1],
        [7, 19.99],
        [12, 145.7],
        [1, 1234.56],
      ] as Array<[number, number]>,
      descuento: 150,
      servicios: [
        [15, 2],
        [33.33, 1],
      ] as Array<[number, number]>,
      flete: 50,
      seguros: 10,
      ieps: 87.45,
      envio: 120,
      programaBordados: 35.5,
      bordadoPantalonesExtras: 12.25,
      serigrafia: 40,
      reflejante: 18.9,
    };
    const { granTotal, ivaAmount } = previewGranTotal(caso);
    const esperado = backendGranTotal({
      lineas: caso.lineas,
      descuento: caso.descuento,
      servicios: caso.servicios,
      cargos: [
        caso.flete,
        caso.seguros,
        caso.ieps,
        caso.envio,
        caso.programaBordados,
        caso.bordadoPantalonesExtras,
        caso.serigrafia,
        caso.reflejante,
      ],
    });
    // Σ líneas 3123.19 − 150 + servicios 63.33 + cargos 374.10 = 3410.62 → × 1.16
    expect(esperado).toBe(3956.32);
    expect(granTotal).toBe(esperado);
    expect(ivaAmount).toBe(545.7);
  });

  test("el IEPS entra antes del IVA: sin él el total queda corto por ieps × 1.16", () => {
    const base = {
      lineas: [[10, 100]] as Array<[number, number]>,
      descuento: 0,
      servicios: [] as Array<[number, number]>,
      flete: 0,
      seguros: 0,
      envio: 0,
      programaBordados: 0,
      bordadoPantalonesExtras: 0,
      serigrafia: 0,
      reflejante: 0,
    };
    const conIeps = previewGranTotal({ ...base, ieps: 80 }).granTotal;
    const sinIeps = previewGranTotal({ ...base, ieps: 0 }).granTotal;
    expect(conIeps).toBe(1252.8);
    expect(Number((conIeps - sinIeps).toFixed(2))).toBe(92.8);
  });

  test("coincide con el redondeo único del servidor en cualquier base con centavos", () => {
    const distintos: number[] = [];
    for (let cents = 0; cents <= 200_000; cents += 7) {
      const amount = cents / 100;
      const { granTotal } = computePedidoMesaControlTotals(
        amount,
        {
          flete: 0,
          seguros: 0,
          ieps: 0.01,
          envio: 0,
          programaBordados: 0,
          bordadoPantalonesExtras: 0,
          serigrafia: 0,
          reflejante: 0,
          serviciosExtras: 0,
        },
        IVA,
      );
      const esperado = backendGranTotal({
        lineas: [[1, amount]],
        descuento: 0,
        servicios: [],
        cargos: [0.01],
      });
      if (granTotal !== esperado) distintos.push(amount);
    }
    expect(distintos).toEqual([]);
  });
});
