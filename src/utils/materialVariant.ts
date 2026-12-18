/**
 * Un material de producción es el producto MÁS su color (una variante), como lo
 * agrupa el backend desde nucleo-erp#1930: dos colores del mismo producto son
 * filas distintas, y la fila sin color convive con ellas.
 */

/**
 * Llave de una fila de material: `"55"` sin color, `"55:901"` con la variante
 * 901. Sirve de `key` de React y para agrupar o buscar por material + color.
 */
export const materialVariantKey = (
  materialId: number,
  variantId: number | null | undefined,
): string => (variantId == null ? String(materialId) : `${materialId}:${variantId}`);

/**
 * "SHIFON - NEGRO", el formato con que el backend ya manda el nombre en OP,
 * pre-orden, compras y planeación. Solo para las respuestas que traen el color
 * aparte (BOM y consumo por talla). Sin color, el nombre tal cual.
 */
export const materialNameWithColor = (
  nombre: string,
  color: string | null | undefined,
): string => {
  const colorLimpio = color?.trim();
  return colorLimpio ? `${nombre} - ${colorLimpio}` : nombre;
};
