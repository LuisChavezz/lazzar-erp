import type { ShipmentOnboardingPacking } from "../interfaces/shipping-onboarding.interface";

/**
 * Almacén donde están hoy las prendas de un packing, de donde sale el despacho
 * (`almacen_actual_nombre`, resuelto por el backend). Un backend anterior que
 * no lo mande cae al almacén con el que se creó el picking (`almacen_nombre`).
 * Mismo rotulado que el paso del empaque: solo el nombre (EC-1088).
 */
export const packingAlmacenActual = (
  packing: Pick<ShipmentOnboardingPacking, "almacen_nombre" | "almacen_actual_nombre"> | null | undefined,
): string => packing?.almacen_actual_nombre ?? packing?.almacen_nombre ?? "—";
