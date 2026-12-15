import { formatShortCalendarDate } from "@/src/utils/formatDate";
import type { StockDigitalEntradaTipo } from "../interfaces/digital-stock.interface";

const TIPO_LABEL: Record<StockDigitalEntradaTipo, string> = {
  produccion: "Orden de producción",
  compra: "Orden de compra",
};

interface DigitalStockProximaEntradaProps {
  fecha: string | null;
  folio: string | null;
  tipo: StockDigitalEntradaTipo | null;
}

/**
 * Próxima entrada de un SKU o un color: la fecha y, debajo, el folio de la OP/OC
 * que la trae. Sin color propio: lo hereda de quien la contiene (texto
 * accionable en la matriz, texto plano en la tabla por SKU).
 */
export function DigitalStockProximaEntrada({ fecha, folio, tipo }: DigitalStockProximaEntradaProps) {
  return (
    <span className="inline-flex flex-col items-start leading-tight" title={tipo ? TIPO_LABEL[tipo] : undefined}>
      <span className="whitespace-nowrap tabular-nums">{fecha ? formatShortCalendarDate(fecha) : "Sin fecha"}</span>
      {folio && <span className="font-mono text-[11px] whitespace-nowrap">{folio}</span>}
    </span>
  );
}
