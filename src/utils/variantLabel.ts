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
export const describeVariant = ({ nombre, color, talla }: VariantLabelParts): string => {
  const base = nombre?.trim() ?? "";
  const colorLimpio = color?.trim() ?? "";
  const yaTraeColor =
    colorLimpio !== "" && ` ${base} `.toLowerCase().includes(` ${colorLimpio} `.toLowerCase());
  return [base, variantAttributesLabel(yaTraeColor ? null : colorLimpio, talla?.trim())]
    .filter(Boolean)
    .join(" · ");
};
