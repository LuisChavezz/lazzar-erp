import { productCodesText, productCodesTitle } from "@/src/utils/productCodes";

interface QuoteLineProductCodesProps {
  /** Producto de la partida (`findLineProduct`); `undefined` sin producto de catálogo. */
  product?: { codigo?: string | null; cod_proscai?: string | null };
}

/**
 * Códigos del producto bajo la descripción de una partida (EC-1058): en el
 * catálogo oficial los nombres se repiten y el código es lo que distingue a
 * los homónimos. Misma regla que los selectores (`productCodesText`, EC-1056).
 * Sin códigos —muestra, producto fuera del catálogo o sin ninguno— no pinta nada.
 */
export function QuoteLineProductCodes({ product }: QuoteLineProductCodesProps) {
  const codes = productCodesText(product?.codigo, product?.cod_proscai);
  if (!codes) return null;
  return (
    <div
      className="text-[11px] text-slate-500 dark:text-slate-400"
      title={productCodesTitle(product?.codigo, product?.cod_proscai)}
    >
      {codes}
    </div>
  );
}
