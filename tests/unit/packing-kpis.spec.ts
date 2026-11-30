import { expect, test } from "@playwright/test";
import { PACKING_EXPORT_COLUMNS } from "@/src/features/packing/utils/packingExport";
import { packingKpiTexts } from "@/src/features/packing/utils/packing.utils";
import type { PackingListItem } from "@/src/features/packing/interfaces/packing.interface";

/** EC-992: los KPIs de Embarque y las piezas de la exportación los calcula el backend. */

test("los KPIs de `kpis/` solo reciben formato; el peso llega como texto", () => {
  expect(
    packingKpiTexts({
      generado_en: "2026-11-30T10:00:00-06:00",
      total_lineas_empacadas: 1234,
      total_cajas: 0,
      peso_total: "1040.500",
    }),
  ).toEqual({ lineas: "1,234", cajas: "0", peso: "1,040.5 kg" });
});

test("sin respuesta, los KPIs son guiones y no ceros", () => {
  expect(packingKpiTexts(undefined)).toEqual({ lineas: "—", cajas: "—", peso: "—" });
});

test("la exportación toma las piezas de la fila ligera, también en un cancelado", () => {
  const piezas = PACKING_EXPORT_COLUMNS.find((column) => column.header === "Piezas")!;
  const row = (estado: PackingListItem["estado"], total: number) =>
    ({ estado, piezas: total }) as PackingListItem;
  expect(piezas.text(row("PENDIENTE", 12.5))).toBe("12.5");
  expect(piezas.text(row("CANCELADO", 9))).toBe("9");
});
