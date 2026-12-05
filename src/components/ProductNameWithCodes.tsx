import { productCodesText, productCodesTitle } from "@/src/utils/productCodes";

interface ProductNameWithCodesProps {
  nombre: string;
  /** `codigo` del producto (desarrollo); `null`/`""` sin código. */
  codigo?: string | null;
  /** `cod_proscai` del producto (catálogo oficial); `null`/`""` sin código. */
  codProscai?: string | null;
  /** Reemplaza las clases del párrafo (no se combinan: no hay `tailwind-merge`). */
  className?: string;
}

const DEFAULT_CLASS_NAME =
  "flex min-w-0 items-baseline gap-2 text-sm font-semibold text-slate-800 dark:text-white";

/**
 * Nombre de un producto en una fila de selector, con sus códigos al lado
 * (`codigo` y `cod_proscai`, según `productDisplayCodes`): en el catálogo
 * oficial los nombres se repiten entre productos y el código es lo que los
 * distingue (EC-1054, EC-1056). Sin códigos, solo el nombre.
 */
export function ProductNameWithCodes({
  nombre,
  codigo,
  codProscai,
  className = DEFAULT_CLASS_NAME,
}: ProductNameWithCodesProps) {
  const codes = productCodesText(codigo, codProscai);
  return (
    <p className={className}>
      <span className="truncate">{nombre}</span>
      {codes && (
        <span
          className="shrink-0 font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400"
          title={productCodesTitle(codigo, codProscai)}
        >
          {codes}
        </span>
      )}
    </p>
  );
}
