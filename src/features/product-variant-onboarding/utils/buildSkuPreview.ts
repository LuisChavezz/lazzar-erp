/** Lo que el SKU necesita del producto (fila de `producto/selector/`). */
export interface SkuPreviewProduct {
  /** `Producto.codigo`; `null`/`""` en el catálogo oficial. */
  codigo: string | null | undefined;
  /** `Producto.cod_proscai`; `""` sin código. */
  cod_proscai: string | null | undefined;
}

/** Lo que el SKU necesita del color (`/catalogo/color/`). */
export interface SkuPreviewColor {
  codigo: string;
  /** Clave Proscai del color; `null` = sin clave. */
  cod_proscai?: string | null;
}

/** Lo que el SKU necesita de la talla (`/catalogo/talla/`). */
export interface SkuPreviewTalla {
  nombre: string;
  /** Clave Proscai de la talla; `null` = sin clave. No siempre es `nombre` (`2XCH` → `2XC`). */
  cod_proscai?: string | null;
}

interface SkuPreviewParts {
  product: SkuPreviewProduct | undefined;
  color: SkuPreviewColor | undefined;
  /** Talla elegida; `undefined` cuando la variante no lleva talla o aún no se elige. */
  talla: SkuPreviewTalla | undefined;
}

/** Clave Proscai como la lee el backend: `(clave or "").strip().upper()`. */
const proscaiKey = (value: string | null | undefined): string => (value ?? "").trim().toUpperCase();

/**
 * ¿El backend arma el SKU OFICIAL para este producto? Sí cuando no tiene
 * `codigo` (`null` o `""`), igual que `if producto.codigo` en `_sku_onboarding`
 * (EC-1057). Con `codigo` usa el formato de desarrollo.
 */
export const usesOfficialSku = (product: SkuPreviewProduct): boolean => !product.codigo;

/** ¿Tiene clave Proscai (sin espacios) este producto, color o talla? */
export const hasProscaiKey = (item: { cod_proscai?: string | null }): boolean =>
  proscaiKey(item.cod_proscai) !== "";

/**
 * ¿Este color o talla necesita clave Proscai y no la tiene? Solo con un producto
 * oficial (sin `codigo`): ahí el backend arma el SKU con las claves y responde
 * 400 bajo `color`/`talla` si falta (EC-1057). Sin producto o con `codigo`,
 * nunca. Decide qué opciones se ofrecen deshabilitadas y si el color ya elegido
 * se limpia al cambiar a un producto oficial.
 */
export const optionLacksRequiredProscaiKey = (
  product: SkuPreviewProduct | undefined,
  option: { cod_proscai?: string | null },
): boolean => product !== undefined && usesOfficialSku(product) && !hasProscaiKey(option);

/**
 * ¿Puede el backend generar el SKU de este producto? No si no tiene `codigo`
 * ni `cod_proscai`: responde 400 bajo `producto`.
 */
export const canGenerateSku = (product: SkuPreviewProduct): boolean =>
  Boolean(product.codigo) || hasProscaiKey(product);

/**
 * SKU ESTIMADO, solo informativo: replica `_sku_onboarding` del backend
 * (`catalogo/api/views.py`) para que el usuario vea qué se va a generar. El
 * SKU real lo devuelve el servidor en el 201.
 *
 * - Con `codigo` (desarrollo): `CODIGO-COLOR[-TALLA]` con el `codigo` del
 *   color y el `nombre` de la talla, en mayúsculas.
 * - Sin `codigo` (catálogo oficial, EC-1057): `cod_proscai` del producto +
 *   clave Proscai del color + clave Proscai de la talla (si lleva), sin
 *   separador, cada una recortada y en mayúsculas.
 *
 * Devuelve `null` mientras falte alguna pieza o si falta una clave que el
 * backend exigiría (responderá su propio 400 bajo `producto`, `color` o `talla`).
 */
export const buildSkuPreview = ({ product, color, talla }: SkuPreviewParts): string | null => {
  if (!product || !color) return null;

  if (!usesOfficialSku(product)) {
    if (!color.codigo) return null;
    const parts = [product.codigo, color.codigo, ...(talla ? [talla.nombre] : [])];
    return parts.join("-").trim().toUpperCase();
  }

  const productKey = proscaiKey(product.cod_proscai);
  const colorKey = proscaiKey(color.cod_proscai);
  if (!productKey || !colorKey) return null;
  if (!talla) return `${productKey}${colorKey}`;
  const tallaKey = proscaiKey(talla.cod_proscai);
  return tallaKey ? `${productKey}${colorKey}${tallaKey}` : null;
};
