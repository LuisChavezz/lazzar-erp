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

  test("un extremo con hora se lee en su día de México, como formatShortCalendarDate", () => {
    // 03:00 UTC del 29 de noviembre = 28 de noviembre en México.
    expect(formatShortCalendarDateRange("2026-11-29T03:00:00Z", "2026-12-01")).toBe(
      "28 nov – 01 dic 2026",
    );
    expect(formatShortCalendarDateRange("2026-11-28T00:00:00-06:00", "2026-11-28T23:30:00-06:00")).toBe(
      formatShortCalendarDate("2026-11-28T00:00:00-06:00"),
    );
    expect(formatShortCalendarDateRange("2026-12-30", "2027-01-13T12:00:00-06:00")).toBe(
      "30 dic 2026 – 13 ene 2027",
    );
  });

  test("un datetime que no parsea: —", () => {
    expect(formatShortCalendarDateRange("2026-11-28Tbasura", "2026-12-01")).toBe("—");
  });

  test("el primer y el último día del mes no se corren de día", () => {
    expect(formatShortCalendarDateRange("2026-01-01", "2026-01-31")).toBe("01 – 31 ene 2026");
    expect(formatShortCalendarDateRange("2025-12-31", "2026-01-01")).toBe(
      "31 dic 2025 – 01 ene 2026",
    );
  });
});
