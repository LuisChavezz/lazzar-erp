"use client";

import { useRef } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "@/src/components/Icons";
import { Loader } from "@/src/components/Loader";
import { useSizeOrderCatalog } from "@/src/features/sizes/hooks/useSizeOrderCatalog";
import { compareBySizeOrder } from "@/src/features/sizes/utils/sizeOrder";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";
import { buildDigitalStockMatrix } from "../utils/digitalStockMatrix";
import { DigitalStockMatrix } from "./DigitalStockMatrix";

interface DigitalStockMatrixViewProps {
  rows: StockDigitalFila[];
  page: number;
  pageSize: number;
  total: number | undefined;
  onPageChange: (page: number) => void;
  isLoading: boolean;
  isError: boolean;
  errorMessage: string;
  onRetry: () => void;
  /** Llega una página o búsqueda nueva: se atenúa lo anterior. */
  isTransitioning: boolean;
  hasActiveCriteria: boolean;
  onClearCriteria: () => void;
  onViewDetail: (fila: StockDigitalFila) => void;
}

/**
 * Estados y paginación de la matriz. La página es de PRODUCTOS
 * (`?agrupar=producto`): `total` y `pageSize` cuentan productos, y cada página
 * trae todos los SKUs de los suyos.
 */
export function DigitalStockMatrixView({
  rows,
  page,
  pageSize,
  total,
  onPageChange,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  isTransitioning,
  hasActiveCriteria,
  onClearCriteria,
  onViewDetail,
}: DigitalStockMatrixViewProps) {
  // Las columnas de talla van en el orden del catálogo; mientras carga, el orden
  // de llegada (por SKU) las pondría alfabéticas, así que se espera. Si falla, se
  // pinta con el orden de llegada en vez de bloquear la pantalla.
  const { sizeOrderCatalog, isLoading: isSizeOrderLoading } = useSizeOrderCatalog();
  const compareSize = compareBySizeOrder(sizeOrderCatalog);
  // El paginador está al final de una lista larga: al cambiar de página se
  // vuelve al inicio, o el usuario se quedaría viendo el último producto.
  const topRef = useRef<HTMLDivElement>(null);
  const goToPage = (next: number) => {
    onPageChange(next);
    topRef.current?.scrollIntoView({ block: "start" });
  };

  if (isLoading || isSizeOrderLoading) {
    return <Loader className="py-20" title="Cargando stock digital..." />;
  }

  if (isError) {
    return (
      <div role="alert" className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 px-6 py-8 text-center">
        <p className="text-sm font-semibold text-red-700 dark:text-red-300">Error al cargar el stock digital</p>
        <p className="mt-1 text-sm text-red-700/90 dark:text-red-300/90">{errorMessage}</p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 px-6 py-12 text-center">
        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          {hasActiveCriteria ? "Nada coincide con tu búsqueda" : "No hay SKUs de producto terminado"}
        </p>
        {hasActiveCriteria && (
          <>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Revisa el código o prueba con menos palabras.
            </p>
            <button
              type="button"
              onClick={onClearCriteria}
              className="mt-4 rounded-xl border border-slate-200 dark:border-white/10 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 cursor-pointer"
            >
              Limpiar búsqueda y filtros
            </button>
          </>
        )}
      </div>
    );
  }

  const products = buildDigitalStockMatrix(rows, (a, b) => compareSize(a.id ?? a.nombre, b.id ?? b.nombre));
  const pageCount = total !== undefined ? Math.max(1, Math.ceil(total / pageSize)) : page;
  const hasNext = page < pageCount;
  const first = (page - 1) * pageSize + 1;
  const last = first + products.length - 1;

  return (
    <div ref={topRef} className="space-y-3 scroll-mt-4">
      <div aria-busy={isTransitioning} className={isTransitioning ? "opacity-60 transition-opacity" : "transition-opacity"}>
        <DigitalStockMatrix products={products} onViewDetail={onViewDetail} />
      </div>

      <nav
        aria-label="Paginación del stock digital"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/10 px-4 py-2.5"
      >
        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          Productos {first.toLocaleString("es-MX")}–{last.toLocaleString("es-MX")}
          {total !== undefined && <> de {total.toLocaleString("es-MX")}</>}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => goToPage(page - 1)}
            disabled={page <= 1 || isTransitioning}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 cursor-pointer"
          >
            <ChevronLeftIcon className="w-4 h-4" aria-hidden="true" />
            Anterior
          </button>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Página {page.toLocaleString("es-MX")} de {pageCount.toLocaleString("es-MX")}
          </span>
          <button
            type="button"
            onClick={() => goToPage(page + 1)}
            disabled={!hasNext || isTransitioning}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 cursor-pointer"
          >
            Siguiente
            <ChevronRightIcon className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </nav>
    </div>
  );
}
