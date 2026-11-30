import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PackingStats } from "@/src/features/packing/components/PackingStats";
import { PACKING_EXPORT_COLUMNS } from "@/src/features/packing/utils/packingExport";
import { packingKpiTexts } from "@/src/features/packing/utils/packing.utils";
import type { PackingListItem, PackingsKpis } from "@/src/features/packing/interfaces/packing.interface";
import { toReactElement } from "./support/pwJsx";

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

const KPIS: PackingsKpis = {
  generado_en: "2026-11-30T10:00:00-06:00",
  total_lineas_empacadas: 72,
  total_cajas: 21,
  peso_total: "88.000",
};
const renderStats = (kpis: PackingsKpis | undefined, isInitialError = false) =>
  renderToStaticMarkup(
    toReactElement(
      createElement(PackingStats, { kpis, isInitialError, isRetrying: false, onRetry: () => undefined }),
    ),
  );

test("«Actividad registrada» solo acompaña a una cifra, nunca a un guion", () => {
  expect(renderStats(KPIS)).toContain("Actividad registrada");
  const loading = renderStats(undefined);
  expect(loading).toContain("—");
  expect(loading).not.toContain("Actividad registrada");
  expect(loading).not.toContain("Reintentar");
});

test("si los KPIs no cargan, se dice y se ofrece reintentar en lugar de los guiones", () => {
  const html = renderStats(undefined, true);
  expect(html).toContain("No se pudieron cargar los indicadores");
  expect(html).toContain("Reintentar");
  expect(html).not.toContain("—");
  expect(html).not.toContain("Actividad registrada");
});

test("la exportación toma las piezas de la fila ligera, también en un cancelado", () => {
  const piezas = PACKING_EXPORT_COLUMNS.find((column) => column.header === "Piezas")!;
  const row = (estado: PackingListItem["estado"], total: number) =>
    ({ estado, piezas: total }) as PackingListItem;
  expect(piezas.text(row("PENDIENTE", 12.5))).toBe("12.5");
  expect(piezas.text(row("CANCELADO", 9))).toBe("9");
});
