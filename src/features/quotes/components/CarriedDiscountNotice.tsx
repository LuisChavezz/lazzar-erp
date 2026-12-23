import type { CarriedDiscountAdjustment } from "../utils/quoteFormSubtotals";
import { formatQuoteAmount } from "../utils/formatQuoteAmount";

type CarriedDiscountNoticeProps = {
  /** `getCarriedDiscountAdjustment`; `null` si el descuento no cambia: no se pinta nada. */
  adjustment: CarriedDiscountAdjustment | null;
  monedaCodigo: string | null;
};

/**
 * Aviso de que el descuento global guardado se ajustará al guardar, con el
 * importe anterior y el nuevo. Lo comparten la edición de cotización (junto a
 * los totales, EC-1175) y la del pedido en Mesa de Control (EC-1135).
 */
export function CarriedDiscountNotice({ adjustment, monedaCodigo }: CarriedDiscountNoticeProps) {
  if (!adjustment) return null;
  return (
    <div
      role="status"
      className="rounded-xl border border-amber-200 dark:border-amber-500/20 bg-amber-50/60 dark:bg-amber-500/5 p-4 space-y-1"
    >
      <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
        El descuento global se ajustará al guardar.
      </p>
      <p className="text-xs text-slate-600 dark:text-slate-300">
        De{" "}
        <span className="font-mono font-semibold whitespace-nowrap">
          {formatQuoteAmount(adjustment.from, monedaCodigo)}
        </span>{" "}
        a{" "}
        <span className="font-mono font-semibold whitespace-nowrap">
          {formatQuoteAmount(adjustment.to, monedaCodigo)}
        </span>
      </p>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {adjustment.from < 0
          ? "Un descuento no puede ser negativo."
          : "El descuento no puede ser mayor que el subtotal de las partidas."}{" "}
        El gran total se calcula con el descuento ajustado.
      </p>
    </div>
  );
}
