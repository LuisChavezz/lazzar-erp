import type React from "react";
import { isProscaiCodeRedundant, splitSku, type LineCodes } from "@/src/utils/sku";

/**
 * Identificador de un renglón, fácil de leer:
 *  - con SKU de variante (producto terminado): "1000 / 503 / CH" (modelo /
 *    color / talla, como Inditex), con el SKU crudo en el `title`;
 *  - sin variante (materia prima): el código del producto.
 * Debajo, en tenue, el código Proscai cuando existe y el SKU no lo trae ya al
 * inicio (catálogo oficial: `B00066` en `B00066ARE2XC`, EC-1054). Sin SKU se
 * muestra siempre: puede ser lo único que identifica el renglón.
 */
export function SkuCode({ linea }: { linea: LineCodes }) {
  const sku = linea.producto_variante_sku?.trim();
  const codigo = linea.producto_codigo?.trim();
  const proscai = isProscaiCodeRedundant(sku, linea.producto_cod_proscai)
    ? undefined
    : linea.producto_cod_proscai?.trim();
  const parts = splitSku(sku);

  let main: React.ReactNode;
  if (parts) {
    const slash = <span className="mx-0.5 text-slate-300 dark:text-slate-600">/</span>;
    main = (
      <span title={`SKU ${sku} · modelo ${parts.modelo}, color ${parts.color}, talla ${parts.talla}`}>
        {parts.modelo}
        {slash}
        {parts.color}
        {slash}
        <span className="text-sky-700 dark:text-sky-300">{parts.talla}</span>
      </span>
    );
  } else if (sku) {
    main = <span title={`SKU ${sku}`}>{sku}</span>;
  } else if (codigo) {
    main = (
      <span title={`Código del producto ${codigo}`}>
        <span className="mr-1 font-sans text-[10px] font-normal text-slate-400 dark:text-slate-500">Cód.</span>
        {codigo}
      </span>
    );
  } else {
    main = "—";
  }

  return (
    <span className="inline-flex flex-col font-mono font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
      {main}
      {proscai && (
        <span
          className="font-sans text-[10px] font-normal text-slate-400 dark:text-slate-500"
          title={`Código Proscai ${proscai}`}
        >
          Proscai {proscai}
        </span>
      )}
    </span>
  );
}

/**
 * SKU en línea para textos corridos (renglón de la OC en captura): hereda la
 * letra del texto que lo rodea y solo intercala "/" sin espacios
 * ("1000/503/3XG"), para no ensanchar el renglón.
 */
export function SkuInline({ sku }: { sku: string }) {
  const parts = splitSku(sku);
  if (!parts) return <>{sku}</>;
  return (
    <span title={`SKU ${sku}`}>
      {parts.modelo}
      <span className="font-normal text-slate-400 dark:text-slate-500">/</span>
      {parts.color}
      <span className="font-normal text-slate-400 dark:text-slate-500">/</span>
      {parts.talla}
    </span>
  );
}
