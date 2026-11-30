import { expect, test } from "@playwright/test";
import { SHIPPING_EXPORT_COLUMNS, shippingExportSummary } from "@/src/features/shipping/utils/shippingExport";
import type { ShipmentListItem } from "@/src/features/shipping/interfaces/shipping.interface";

/**
 * EC-945: un envío cancelado no suma piezas en el resumen de la exportación.
 * Los totales vienen en la fila ligera (EC-992). Del filtro por piezas los
 * excluye el backend.
 */

const shipment = (estado: ShipmentListItem["estado"], piezas: number): ShipmentListItem =>
  ({ estado, piezas, lineas: 2, cajas: 1, guia: "" }) as ShipmentListItem;

test("el resumen cuenta los envíos vigentes y sus piezas, y los cancelados aparte", () => {
  expect(shippingExportSummary([shipment("ACTIVO", 2), shipment("ACTIVO", 2)])).toBe("2 envíos · 4 pzas");
  expect(
    shippingExportSummary([shipment("ACTIVO", 2), shipment("CANCELADO", 9), shipment("CANCELADO", 1)]),
  ).toBe("1 envío · 2 pzas · 2 cancelados");
});

test("la exportación toma piezas, líneas y cajas de la fila, también en un cancelado", () => {
  const text = (header: string) =>
    SHIPPING_EXPORT_COLUMNS.find((column) => column.header === header)!.text(shipment("CANCELADO", 9.5));
  expect([text("Piezas"), text("Líneas"), text("Cajas")]).toEqual(["9.5", "2", "1"]);
});
