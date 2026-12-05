/**
 * Códigos con los que se muestra un PRODUCTO (no una variante) en selectores y
 * etiquetas: su `codigo` (desarrollo) y su `cod_proscai` (catálogo oficial).
 *
 * En el catálogo oficial `codigo` es `null` y el `cod_proscai` es lo que
 * distingue a los productos con el mismo nombre; en desarrollo `cod_proscai` no
 * es único. Por eso se muestran los dos cuando existen, salvo que sean el mismo
 * código (EC-1056).
 */

/** Los códigos que se pintan, ya recortados; `""` el que no se muestra. */
export interface ProductDisplayCodes {
  codigo: string;
  codProscai: string;
}

/** Código para comparar: sin espacios alrededor y en mayúsculas; `""` sin valor. */
const normalizeCode = (code: string | null | undefined): string => code?.trim().toUpperCase() ?? "";

/**
 * Regla de visualización: los dos códigos si existen y son distintos
 * (comparados sin espacios y sin distinguir mayúsculas), uno solo si es el
 * único o si los dos son el mismo, ninguno si no hay. Se muestran tal como
 * llegan, solo recortados.
 */
export const productDisplayCodes = (
  codigo: string | null | undefined,
  codProscai: string | null | undefined,
): ProductDisplayCodes => {
  const own = codigo?.trim() ?? "";
  const proscai = codProscai?.trim() ?? "";
  const repeated = own !== "" && normalizeCode(own) === normalizeCode(proscai);
  return { codigo: own, codProscai: repeated ? "" : proscai };
};

/** Los códigos visibles en una línea (`"10001 · B00066"`); `""` si no hay ninguno. */
export const productCodesText = (
  codigo: string | null | undefined,
  codProscai: string | null | undefined,
): string => {
  const codes = productDisplayCodes(codigo, codProscai);
  return [codes.codigo, codes.codProscai].filter(Boolean).join(" · ");
};

/** Qué es cada código visible, para un `title` (`"Código 10001 · Código Proscai B00066"`). */
export const productCodesTitle = (
  codigo: string | null | undefined,
  codProscai: string | null | undefined,
): string => {
  const codes = productDisplayCodes(codigo, codProscai);
  return [
    codes.codigo && `Código ${codes.codigo}`,
    codes.codProscai && `Código Proscai ${codes.codProscai}`,
  ]
    .filter(Boolean)
    .join(" · ");
};

/**
 * Etiqueta de texto de un producto: `nombre (códigos)`, o solo el nombre sin
 * códigos. Para opciones, botones y nombres accesibles, donde no cabe marcado.
 */
export const productLabel = (
  nombre: string,
  codigo: string | null | undefined,
  codProscai: string | null | undefined,
): string => {
  const codes = productCodesText(codigo, codProscai);
  return codes ? `${nombre} (${codes})` : nombre;
};
