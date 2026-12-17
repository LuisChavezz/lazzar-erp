import { expect, test } from "@playwright/test";
import {
  computePedidoMesaControlTotals,
  isDroppedServiceRow,
  requiresServiceName,
  toPayloadServiceQuantity,
  withPayloadPrices,
} from "@/src/features/orders/utils/pedidoMesaControlTotals";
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
    withPayloadPrices(lineas.map(([cantidad, precio]) => item(cantidad, precio))),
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
      serviciosExtras: servicios.map(([monto, cantidad]) => ({ monto, cantidad })),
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
          serviciosExtras: [],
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

test.describe("redondeo a centavos como el payload (code review EC-1135)", () => {
  /** Lo que el payload de editar-mesa-control manda para un importe o un precio. */
  const sent = (value: number) => Number(String(value.toFixed(2)));

  test("precio 10.004 × 10: el recorte usa el bruto del servidor y no provoca el 400", () => {
    const items = withPayloadPrices([item(10, 10.004)]);
    const { subtotal, descuentoTotal } = computeCarriedDiscountSubtotals(items, 150);
    // El servidor recibe precio "10.00": su subtotal es 100.00.
    const serverSubtotal = backendGranTotal({ lineas: [[10, sent(10.004)]], descuento: 0, servicios: [], cargos: [] }) / 1.16;
    expect(subtotal).toBe(100);
    expect(Number(serverSubtotal.toFixed(2))).toBe(100);
    // Lo que se envía como descuento_global no supera ese subtotal.
    expect(Number(descuentoTotal.toFixed(2))).toBeLessThanOrEqual(100);
    expect(descuentoTotal).toBe(100);
  });

  test("un cargo con tres decimales: la vista previa da lo que produce el payload", () => {
    const flete = 10.005;
    const seguros = 3.333;
    const preview = previewGranTotal({
      lineas: [[2, 99.999]],
      descuento: 0,
      servicios: [[12.345, 2]],
      flete,
      seguros,
      ieps: 0,
      envio: 0,
      programaBordados: 0,
      bordadoPantalonesExtras: 0,
      serigrafia: 0,
      reflejante: 0,
    });
    const esperado = backendGranTotal({
      lineas: [[2, sent(99.999)]],
      descuento: 0,
      servicios: [[sent(12.345), 2]],
      cargos: [sent(flete), sent(seguros)],
    });
    expect(preview.granTotal).toBe(esperado);
  });

  test("la cotización no cambia: computeCarriedDiscountSubtotals sigue con el precio sin redondear", () => {
    const { subtotal, descuentoTotal } = computeCarriedDiscountSubtotals([item(10, 10.004)], 150);
    expect(subtotal).toBeCloseTo(100.04, 10);
    expect(descuentoTotal).toBeCloseTo(100.04, 10);
  });
});

test.describe("cantidad de servicios extra como el payload (EC-1135)", () => {
  test("vacía y en 0 cuentan como 1 en la vista previa, igual que en el payload", () => {
    const cargosSin = {
      flete: 0, seguros: 0, ieps: 0, envio: 0, programaBordados: 0,
      bordadoPantalonesExtras: 0, serigrafia: 0, reflejante: 0,
    };
    // Lo que el payload manda: `cantidad: toPayloadServiceQuantity(service.cantidad)`.
    const enviados = [undefined, "", 0, 3].map((cantidad) => toPayloadServiceQuantity(cantidad));
    expect(enviados).toEqual([1, 1, 1, 3]);
    const preview = computePedidoMesaControlTotals(
      100,
      { ...cargosSin, serviciosExtras: [{ monto: 50, cantidad: toPayloadServiceQuantity("") }, { monto: 20, cantidad: toPayloadServiceQuantity(0) }] },
      IVA,
    );
    const esperado = backendGranTotal({ lineas: [[1, 100]], descuento: 0, servicios: [[50, 1], [20, 1]], cargos: [] });
    expect(preview.granTotal).toBe(esperado);
    expect(esperado).toBe(197.2);
  });
});

test.describe("filas de servicios extra sin nombre (EC-1135)", () => {
  const BASE = 1; // un servicio guardado en la posición 0
  const guardado = { nombre: "Flete", monto: 100, cantidad: 1 };
  const vacia = { nombre: "", monto: 0, cantidad: 1 };
  const conMonto = { nombre: " ", monto: 50, cantidad: 1 };
  const conCantidad = { nombre: "", monto: 0, cantidad: 3 };

  test("una nueva con monto (u otra cantidad) y sin nombre bloquea el guardado en su nombre", () => {
    expect(requiresServiceName(conMonto, 1, BASE)).toBe(true);
    expect(requiresServiceName(conCantidad, 1, BASE)).toBe(true);
    expect(isDroppedServiceRow(conMonto, 1, BASE)).toBe(false);
    // Una guardada vacía también bloquea (no se puede descartar).
    expect(requiresServiceName(vacia, 0, BASE)).toBe(true);
  });

  test("una nueva completamente vacía se descarta en el payload y en la vista previa por igual", () => {
    const filas = [guardado, vacia, { ...vacia, monto: "", cantidad: "" }];
    expect(filas.map((s, i) => requiresServiceName(s, i, BASE))).toEqual([false, false, false]);
    const enviadas = filas.filter((s, i) => !isDroppedServiceRow(s, i, BASE));
    expect(enviadas).toEqual([guardado]);
    const cargos = { flete: 0, seguros: 0, ieps: 0, envio: 0, programaBordados: 0, bordadoPantalonesExtras: 0, serigrafia: 0, reflejante: 0 };
    const preview = computePedidoMesaControlTotals(
      200,
      { ...cargos, serviciosExtras: enviadas.map((s) => ({ monto: Number(s.monto), cantidad: toPayloadServiceQuantity(s.cantidad) })) },
      IVA,
    );
    const esperado = backendGranTotal({ lineas: [[1, 200]], descuento: 0, servicios: [[100, 1]], cargos: [] });
    expect(preview.granTotal).toBe(esperado);
  });
});
