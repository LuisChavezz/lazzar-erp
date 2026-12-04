import type React from "react";
import { ExclamationTriangleIcon } from "@/src/components/Icons";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";
import type { useDigitalStockByVariants } from "../hooks/useDigitalStockByVariants";

type DigitalStockLookup = ReturnType<typeof useDigitalStockByVariants>;

const DASH_CLASS = "text-slate-300 dark:text-slate-600";

/**
 * Celda de stock digital de un renglón (EC-978). Nunca bloquea la tabla:
 * - sin variante (muestra, talla sin SKU): "—";
 * - consultando (o esperando el permiso): marcador neutro, anunciado;
 * - la consulta falló (toda, o el bloque de esa variante): ícono de aviso
 *   ámbar, distinto del "—"; el "Reintentar" está en el aviso de la tabla;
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
      <span role="status" className="inline-flex align-middle">
        <span
          className="inline-block h-3 w-10 rounded bg-slate-200 dark:bg-white/10 animate-pulse"
          aria-hidden="true"
        />
        <span className="sr-only">Consultando…</span>
      </span>
    );
  }
  const fila = lookup.byVariant?.get(varianteId);
  if (fila) return <>{render(fila)}</>;
  if (lookup.isInitialError || lookup.failedIds.has(varianteId)) {
    return (
      <span
        className="inline-flex align-middle text-amber-500 dark:text-amber-400"
        title="No se pudo consultar el stock digital"
      >
        <ExclamationTriangleIcon className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="sr-only">No se pudo consultar</span>
      </span>
    );
  }
  return (
    <span className={DASH_CLASS} title="Sin datos de stock digital">
      —
    </span>
  );
}

/**
 * Aviso único sobre la tabla cuando el stock digital no se pudo consultar
 * (todo o algún bloque), con "Reintentar". Sin fallas no pinta nada.
 */
export function DigitalStockLookupNotice({ lookup }: { lookup: DigitalStockLookup }) {
  if (lookup.isLoading || !lookup.hasFailures) return null;
  return (
    <SectionErrorNotice
      title="No se pudo consultar el stock digital"
      message={
        lookup.isInitialError
          ? "Las columnas de stock digital no tienen cifras. El resto del documento está completo."
          : "Algunas tallas no tienen cifras de stock digital (marcadas con aviso). El resto sí."
      }
      onRetry={lookup.retry}
      isRetrying={lookup.isRetrying}
    />
  );
}
