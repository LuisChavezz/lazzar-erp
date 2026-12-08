import { expect, test } from "@playwright/test";
import {
  getEmbroideryModuleMetrics,
  getProductionOrderMetrics,
  getServiceOrderModuleMetrics,
  productionOrderModuleMetrics,
} from "@/src/features/manufacturing/utils/manufacturingDashboardMetrics";
import type { OrderStatusSummary } from "@/src/features/manufacturing/interfaces/orderStatusSummary.interface";

/**
 * EC-1047: el dashboard de Producción arma sus agrupaciones con el `resumen/`
 * por estatus. Cada caso compara contra la regla anterior, aplicada a las
 * filas que darían esos conteos (`legacy*`), incluido un estatus fuera del
 * catálogo, que el backend agrega al final con `estatus_display: null`.
 */

const summary = (counts: Record<number, number>, catalog: number[]): OrderStatusSummary => {
  const extra = Object.keys(counts).map(Number).filter((e) => !catalog.includes(e)).sort((a, b) => a - b);
  const por_estatus = [...catalog, ...extra].map((estatus) => ({
    estatus,
    estatus_display: catalog.includes(estatus) ? `E${estatus}` : null,
    ordenes: counts[estatus] ?? 0,
    cantidad_programada: 0,
  }));
  return {
    total: { ordenes: por_estatus.reduce((s, e) => s + e.ordenes, 0), cantidad_programada: 0 },
    por_estatus,
  };
};

const rows = (counts: Record<number, number>) =>
  Object.entries(counts).flatMap(([estatus, n]) => Array.from({ length: n }, () => Number(estatus)));

const OP_CATALOG = [1, 2, 3, 4, 5, 6, 7];
const OB_CATALOG = [1, 2, 3, 4, 5, 6, 7, 8];

// Reglas anteriores, tal como contaban las filas del listado completo.
const legacyOp = (estatuses: number[]) => ({
  all: estatuses.length,
  counted: estatuses.filter((e) => e !== 7).length,
  active: estatuses.filter((e) => [1, 2, 3, 4, 6].includes(e)).length,
  inProduction: estatuses.filter((e) => e === 3).length,
  completed: estatuses.filter((e) => e === 5).length,
  stopped: estatuses.filter((e) => e === 6).length,
});
const legacyOb = (estatuses: number[]) => {
  const counted = estatuses.filter((e) => e !== 8);
  return {
    total: counted.length,
    activas: counted.filter((e) => e !== 7).length,
    completas: counted.filter((e) => e === 7).length,
    alertas: counted.filter((e) => e === 6).length,
  };
};
const legacyService = (estatuses: number[]) => {
  const vigentes = estatuses.filter((e) => e !== 7);
  return {
    total: vigentes.length,
    activas: vigentes.filter((e) => e >= 1 && e <= 4).length,
    completas: vigentes.filter((e) => e === 5).length,
    alertas: vigentes.filter((e) => e === 6).length,
  };
};

const CASES: Array<Record<number, number>> = [
  {},
  { 1: 3, 2: 1, 3: 4, 4: 2, 5: 10, 6: 2, 7: 5 },
  { 3: 1, 6: 4 },
  { 5: 2, 7: 3, 8: 6, 9: 1 },
  { 0: 2, 1: 1 },
];

test.describe("manufacturingDashboardMetrics", () => {
  for (const counts of CASES) {
    const label = JSON.stringify(counts);

    test(`OP coincide con la regla anterior ${label}`, () => {
      const metrics = getProductionOrderMetrics(summary(counts, OP_CATALOG));
      const { all, counted, active, inProduction, completed, stopped } = metrics;
      expect({ all, counted, active, inProduction, completed, stopped }).toEqual(legacyOp(rows(counts)));
      expect(productionOrderModuleMetrics(metrics)).toEqual({
        total: counted,
        activas: active,
        completas: completed,
        alertas: stopped,
      });
    });

    test(`OB coincide con la regla anterior ${label}`, () => {
      expect(getEmbroideryModuleMetrics(summary(counts, OB_CATALOG))).toEqual(legacyOb(rows(counts)));
    });

    test(`OR/OCM coincide con la regla anterior ${label}`, () => {
      expect(getServiceOrderModuleMetrics(summary(counts, OP_CATALOG))).toEqual(legacyService(rows(counts)));
    });
  }

  test("la distribución de OP lista solo estatus con órdenes, ascendente, y suma el total", () => {
    const metrics = getProductionOrderMetrics(summary({ 9: 1, 6: 2, 1: 3, 0: 1 }, OP_CATALOG));
    expect(metrics.byStatus).toEqual([
      { estatus: 0, display: null, count: 1 },
      { estatus: 1, display: "E1", count: 3 },
      { estatus: 6, display: "E6", count: 2 },
      { estatus: 9, display: null, count: 1 },
    ]);
    expect(metrics.byStatus.reduce((s, e) => s + e.count, 0)).toBe(metrics.all);
  });
});
