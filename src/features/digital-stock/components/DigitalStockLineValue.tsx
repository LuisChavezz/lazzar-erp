import type React from "react";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";
import type { useDigitalStockByVariants } from "../hooks/useDigitalStockByVariants";

type DigitalStockLookup = ReturnType<typeof useDigitalStockByVariants>;

const DASH_CLASS = "text-slate-300 dark:text-slate-600";

/**
 * Celda de stock digital de un renglón (EC-978). Nunca bloquea la tabla:
 * - sin variante (muestra, talla sin SKU): "—";
 * - consultando: marcador neutro del alto del texto;
 * - la consulta falló sin datos previos: "—" con el motivo en `title`;
 * - el backend no devolvió esa variante: "—".
 */
export function DigitalStockLineValue({
  lookup,
  varianteId,
  render,
}: {
  lookup: DigitalStockLookup;
  varianteId: number | null | undefined;
  render: (fila: StockDigitalFila) => React.ReactNode;
}) {
  if (!varianteId) {
    return (
      <span className={DASH_CLASS} title="Sin SKU de catálogo: no hay stock digital que consultar">
        —
      </span>
    );
  }
  if (lookup.isLoading) {
    return (
      <span
        className="inline-block h-3 w-10 align-middle rounded bg-slate-200 dark:bg-white/10 animate-pulse"
        aria-label="Consultando stock digital"
      />
    );
  }
  const fila = lookup.byVariant?.get(varianteId);
  if (!fila) {
    return (
      <span
        className={DASH_CLASS}
        title={lookup.isError ? "No se pudo consultar el stock digital" : "Sin datos de stock digital"}
      >
        —
      </span>
    );
  }
  return <>{render(fila)}</>;
}
