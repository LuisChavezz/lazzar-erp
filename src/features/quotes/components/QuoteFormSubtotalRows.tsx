import { formatQuoteAmount } from "../utils/formatQuoteAmount";

type QuoteFormSubtotalRowsProps = {
  /** BRUTO (`computeLineDiscountSubtotals` / `computeCarriedDiscountSubtotals`). */
  subtotal: number;
  descuentoTotal: number;
  monedaCodigo: string | null;
};

/**
 * Subtotal y descuento global del resumen de `QuoteFormContent` (alta y edición
 * de cotización, pedido en Mesa de Control). `subtotal` es bruto (EC-1084): el
 * descuento se resta una sola vez, aquí, y el IVA va sobre lo que queda más los
 * cargos. El renglón del descuento solo aparece si hay descuento (EC-1085).
 */
export function QuoteFormSubtotalRows({ subtotal, descuentoTotal, monedaCodigo }: QuoteFormSubtotalRowsProps) {
  return (
    <>
      <div className="flex justify-between items-center text-sm">
        <span className="text-slate-500">Subtotal</span>
        <span className="font-medium font-mono text-slate-700 dark:text-slate-200">
          {formatQuoteAmount(subtotal, monedaCodigo)}
        </span>
      </div>
      {Math.round(descuentoTotal * 100) > 0 && (
        <div className="flex justify-between items-center text-sm">
          <span className="text-slate-500">Descuento global</span>
          <span className="font-medium font-mono text-rose-500">
            -{formatQuoteAmount(descuentoTotal, monedaCodigo)}
          </span>
        </div>
      )}
    </>
  );
}
