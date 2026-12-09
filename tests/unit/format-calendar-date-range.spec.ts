import { expect, test } from "@playwright/test";
import { formatShortCalendarDate, formatShortCalendarDateRange } from "@/src/utils/formatDate";

/*
  EC-1070: rango de fechas-calendario sin repetir lo que comparten sus
  extremos, para la columna Entrega de Pedidos programados. Cada extremo se lee
  como `formatShortCalendarDate` (el mismo día en cualquier zona).
*/
test.describe("formatShortCalendarDateRange", () => {
  test("fechas iguales: una sola fecha, la misma que formatShortCalendarDate", () => {
    expect(formatShortCalendarDateRange("2026-05-28", "2026-05-28")).toBe(
      formatShortCalendarDate("2026-05-28"),
    );
    expect(formatShortCalendarDateRange("2026-05-28", "2026-05-28")).toBe("28 may 2026");
  });

  test("mismo mes: mes y año una vez", () => {
    expect(formatShortCalendarDateRange("2026-12-02", "2026-12-05")).toBe("02 – 05 dic 2026");
  });

  test("mismo año: el año una vez", () => {
    expect(formatShortCalendarDateRange("2026-05-28", "2026-06-03")).toBe("28 may – 03 jun 2026");
  });

  test("años distintos: las dos fechas completas", () => {
    expect(formatShortCalendarDateRange("2026-12-28", "2027-01-03")).toBe(
      "28 dic 2026 – 03 ene 2027",
    );
  });

  test("sin un extremo, o con una fecha imposible: —", () => {
    expect(formatShortCalendarDateRange(null, "2026-06-03")).toBe("—");
    expect(formatShortCalendarDateRange("2026-05-28", null)).toBe("—");
    expect(formatShortCalendarDateRange(undefined, undefined)).toBe("—");
    expect(formatShortCalendarDateRange("2026-02-30", "2026-03-02")).toBe("—");
  });

  test("el primer y el último día del mes no se corren de día", () => {
    expect(formatShortCalendarDateRange("2026-01-01", "2026-01-31")).toBe("01 – 31 ene 2026");
    expect(formatShortCalendarDateRange("2025-12-31", "2026-01-01")).toBe(
      "31 dic 2025 – 01 ene 2026",
    );
  });
});
