import { InfoTile } from "./DetailDialogPrimitives";
import { formatMxn } from "@/src/utils/formatCurrency";
import { pesoEquivalent } from "@/src/utils/pesoEquivalent";
import { tipoCambioLabel } from "@/src/utils/tipoCambioLabel";

interface TipoCambioTilesProps {
  /** Código ISO de la moneda del documento. */
  monedaCodigo: string | null;
  /** Pesos por unidad de esa moneda; `null` si no se guardó. */
  tipoCambio: string | null | undefined;
  /** Importes del documento de los que se dice su equivalente en pesos. */
  amounts: { label: string; value: string }[];
}

/**
 * Azulejos del tipo de cambio de un documento y del equivalente en pesos de sus
 * importes, para un `InfoTileGrid`. En MXN no pinta nada; sin tipo de cambio,
 * "Sin capturar" y ningún equivalente.
 */
export function TipoCambioTiles({ monedaCodigo, tipoCambio, amounts }: TipoCambioTilesProps) {
  const label = tipoCambioLabel(monedaCodigo, tipoCambio);
  if (label === null) return null;
  return (
    <>
      <InfoTile label="Tipo de cambio">
        <span className="tabular-nums">{label}</span>
      </InfoTile>
      {amounts.map((amount) => {
        const equivalent = pesoEquivalent(amount.value, tipoCambio);
        return equivalent === null ? null : (
          <InfoTile key={amount.label} label={`${amount.label} (MXN)`}>
            <span className="tabular-nums">{formatMxn(equivalent)}</span>
          </InfoTile>
        );
      })}
    </>
  );
}
