import type { PackingOnboardingLine } from "../interfaces/packing-onboarding.interface";

/** Nombre del producto/variante de una línea candidata, para mostrar en la tabla. */
export function packingLineProductoNombre(row: PackingOnboardingLine): string {
  return row.producto_variante_nombre ?? row.producto_nombre ?? "—";
}

/**
 * Nombre, color y talla: identifica la prenda en un mensaje, sin su id. El
 * nombre de la variante suele terminar en el color ("BATA … BLANCO"): ahí no
 * se repite.
 */
export function packingLineEtiqueta(row: PackingOnboardingLine): string {
  const nombre = packingLineProductoNombre(row);
  const color = row.color_nombre ?? "";
  const yaTraeColor = ` ${nombre} `.toLowerCase().includes(` ${color} `.toLowerCase());
  return [nombre, yaTraeColor ? null : color, row.talla_nombre].filter(Boolean).join(" ");
}
