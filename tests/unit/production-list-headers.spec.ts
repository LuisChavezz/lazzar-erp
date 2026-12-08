import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { tabStatusCount } from "@/src/utils/tabStatusCount";
import {
  BranchHeaderFilter,
  CoberturaHeaderFilter,
  MonthHeaderFilter,
  ObservacionesHeaderFilter,
  OperatorHeaderFilter,
  StatusHeaderFilter,
} from "@/src/features/work-order-avances/components/WorkOrderHeaderFilters";
import { EMBROIDERY_LIST_SCREEN } from "@/src/features/embroidery/constants/embroideryListScreen";
import { REFLECTIVE_LIST_SCREEN } from "@/src/features/reflective-orders/constants/reflectiveListScreen";
import { CORTE_MANGA_LIST_SCREEN } from "@/src/features/corte-manga/constants/corteMangaListScreen";
import { PRODUCTION_ORDER_COLUMNS } from "@/src/features/production-orders/components/ProductionOrderColumns";

/**
 * EC-1047, revisión: los encabezados con filtro de las tablas de Producción son
 * componentes de MÓDULO y las columnas, constantes. Una flecha nueva por render
 * remontaría el menú abierto (y perdería lo tecleado) con cada refetch.
 */

const MODULE_HEADERS = new Set<unknown>([
  StatusHeaderFilter,
  MonthHeaderFilter,
  CoberturaHeaderFilter,
  ObservacionesHeaderFilter,
  OperatorHeaderFilter,
  BranchHeaderFilter,
]);

const TABLES: Array<[string, ColumnDef<never, unknown>[]]> = [
  ["OB", EMBROIDERY_LIST_SCREEN.columns as ColumnDef<never, unknown>[]],
  ["OR", REFLECTIVE_LIST_SCREEN.columns as ColumnDef<never, unknown>[]],
  ["OCM", CORTE_MANGA_LIST_SCREEN.columns as ColumnDef<never, unknown>[]],
  ["OP", PRODUCTION_ORDER_COLUMNS as ColumnDef<never, unknown>[]],
];

for (const [name, columns] of TABLES) {
  test(`${name}: cada columna con filtro usa un encabezado de módulo`, () => {
    const filtered = columns.filter((column) => column.meta?.serverFilter);
    expect(filtered.length).toBeGreaterThan(0);
    for (const column of filtered) {
      expect(MODULE_HEADERS.has(column.header), `${name} ${column.meta?.label}`).toBe(true);
    }
  });
}

test("las columnas son la misma referencia en cada lectura (no una fábrica)", () => {
  expect(EMBROIDERY_LIST_SCREEN.columns).toBe(EMBROIDERY_LIST_SCREEN.columns);
  expect(Array.isArray(PRODUCTION_ORDER_COLUMNS)).toBe(true);
});

test("conteo por pestaña: sin filtro suma la pestaña; con filtro, solo los elegidos de la pestaña", () => {
  const porEstatus = [
    { estatus: "1", count: 4 },
    { estatus: "2", count: 2 },
    { estatus: "6", count: 5 },
    { estatus: "7", count: 8 },
    { estatus: "8", count: 6 },
  ];
  const curso = ["1", "2", "3", "4", "5", "6"];
  const terminadas = ["7", "8"];
  expect(tabStatusCount(porEstatus, curso)).toBe(11);
  expect(tabStatusCount(porEstatus, terminadas)).toBe(14);
  expect(tabStatusCount(porEstatus, curso, ["2"])).toBe(2);
  expect(tabStatusCount(porEstatus, terminadas, ["2"])).toBe(0);
  expect(tabStatusCount(porEstatus, curso, [])).toBe(11);
});
