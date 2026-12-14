import { variantAttributesLabel } from "@/src/features/purchase-orders/utils/purchaseOrderLines";

export interface VariantLabelParts {
  /** Nombre del producto o de la variante. */
  nombre: string | null | undefined;
  color?: string | null;
  talla?: string | null;
}

/**
 * "Producto · Color · Talla" de una prenda, con solo las partes conocidas, para
 * distinguir dos renglones del mismo producto en una etiqueta accesible o en
 * un selector (EC-1088). El color no se repite si el nombre ya lo trae como
 * palabra completa ("BATA … BLANCO"), con la misma regla que
 * `packingLineEtiqueta`; las partes van con el separador de
 * `variantAttributesLabel`. Cadena vacía si no se conoce ninguna.
 */
export const describeVariant = ({ nombre, color, talla }: VariantLabelParts): string =>
  [nombre?.trim() ?? "", variantAttributesLabel(colorNoRepetido(nombre, color), tallaNoRepetida(nombre, talla))]
    .filter(Boolean)
    .join(" · ");

/**
 * La talla, o `null` si el nombre ya TERMINA con ella como palabra aparte: el
 * nombre de una variante del catálogo es "PRODUCTO - COLOR - TALLA"
 * ("CHALECO … - MARINO - G"). Solo cuenta la última palabra, nunca una letra
 * dentro de otra ("M" no se quita por "MARINO").
 */
const tallaNoRepetida = (
  nombre: string | null | undefined,
  talla: string | null | undefined,
): string | null => {
  const tallaLimpia = talla?.trim() ?? "";
  if (!tallaLimpia) return null;
  const ultima = (nombre ?? "").trim().split(/[\s-]+/).pop() ?? "";
  return ultima.toLowerCase() === tallaLimpia.toLowerCase() ? null : tallaLimpia;
};

/**
 * El color que hay que mostrar junto al nombre: `null` si no hay color o si el
 * nombre ya lo trae como palabra completa. La regla de {@link describeVariant},
 * para quien pinta el color aparte (p. ej. en un chip junto a la talla).
 */
export const colorNoRepetido = (
  nombre: string | null | undefined,
  color: string | null | undefined,
): string | null => {
  const colorLimpio = color?.trim() ?? "";
  if (!colorLimpio) return null;
  const base = nombre?.trim() ?? "";
  return ` ${base} `.toLowerCase().includes(` ${colorLimpio} `.toLowerCase()) ? null : colorLimpio;
};
