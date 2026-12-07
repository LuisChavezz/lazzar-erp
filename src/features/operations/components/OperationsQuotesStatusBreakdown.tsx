"use client";

import { LoadingSkeleton } from "@/src/components/LoadingSkeleton";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { formatCurrencyTotalsInline } from "@/src/components/CurrencyTotalsValue";
import { KANBAN_COLUMNS as OPERATIONS_QUOTES_STATUS_COLUMNS } from "@/src/features/quotes/constants/kanbanColumns";
import {
  getQuoteKpiAmounts,
  getQuoteKpiStatusAmounts,
  getQuoteKpiStatusCount,
} from "@/src/features/quotes/utils/quoteKpis";
import { useOperationsQuoteKpis } from "../hooks/useOperationsQuoteKpis";

const COLOR_MAP: Record<number, { dot: string; bar: string; text: string }> = {
  1: {
    dot: "bg-slate-400",
    bar: "bg-slate-400",
    text: "text-slate-600 dark:text-slate-300",
  },
  2: {
    dot: "bg-amber-400",
    bar: "bg-amber-400",
    text: "text-amber-700 dark:text-amber-300",
  },
  3: {
    dot: "bg-emerald-400",
    bar: "bg-emerald-400",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  4: {
    dot: "bg-rose-400",
    bar: "bg-rose-400",
    text: "text-rose-700 dark:text-rose-300",
  },
  5: {
    dot: "bg-orange-400",
    bar: "bg-orange-400",
    text: "text-orange-700 dark:text-orange-300",
  },
};

/**
 * Conteo e importe de los cinco estatus, de `mesa-control/kpis/` (EC-1043): el
 * listado de mesa solo trae los estatus 2 y 5, así que las filas 1, 3 y 4
 * salían siempre en 0. Los importes van por moneda, tal cual los manda el
 * backend (`por_estatus[].por_moneda` y `por_moneda`), nunca sumados entre sí.
 */
export const OperationsQuotesStatusBreakdown = () => {
  const { data: kpis, isLoading, isInitialError, isDefinitiveError, refetch, isFetching } =
    useOperationsQuoteKpis();
  const total = kpis?.total ?? 0;
  // Con varias monedas en el conjunto, TODAS las filas llevan código: una fila
  // de una sola moneda ("$3,184.20") se leería como pesos junto a las demás.
  const forceCodes = kpis ? kpis.por_moneda.length > 1 : false;

  // La fila "Por Autorizar" lee `kpis/` y la tarjeta del mismo nombre
  // (`OperationsKpiGrid`) lee el listado, que las acciones de mesa parchean al
  // instante: pueden diferir hasta que `kpis/` se vuelve a pedir (toda acción
  // de mesa lo invalida). Se acepta ese desfase breve (EC-1043).
  const rows = OPERATIONS_QUOTES_STATUS_COLUMNS.map((operationsQuoteStatusColumn) => {
    const count = kpis ? getQuoteKpiStatusCount(kpis, operationsQuoteStatusColumn.estatus) : 0;
    const amount = formatCurrencyTotalsInline(
      kpis ? getQuoteKpiStatusAmounts(kpis, operationsQuoteStatusColumn.estatus) : [],
      undefined,
      { forceCodes },
    );
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;

    return { ...operationsQuoteStatusColumn, count, amount, pct };
  });

  return (
    <section
      className="bg-white dark:bg-black border border-slate-200 dark:border-white/10 rounded-xl shadow-sm p-6 flex flex-col min-h-88"
      aria-label="Distribución de cotizaciones operativas por estatus"
    >
      <h3 className="font-bold text-slate-800 dark:text-white text-sm mb-5">
        Distribución por Estatus
      </h3>

      {isLoading ? (
        <>
          <div className="space-y-3.5 flex-1">
            {Array.from({ length: 5 }).map((_, index) => (
              <LoadingSkeleton key={index} className="h-9 rounded-lg" />
            ))}
          </div>
          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-white/6 space-y-2">
            <LoadingSkeleton className="h-4 rounded-lg" />
            <LoadingSkeleton className="h-4 rounded-lg" />
          </div>
        </>
      ) : isDefinitiveError ? (
        // 403: no es un fallo de carga, reintentar no cambia nada; sin botón.
        <div className="flex-1 flex items-center justify-center text-center">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No tienes permiso para ver la distribución por estatus.
          </p>
        </div>
      ) : isInitialError || !kpis ? (
        // Mismo aviso que la cola y la actividad reciente.
        <div className="flex-1 flex items-center justify-center">
          <SectionErrorNotice
            variant="inline"
            message="No se pudo cargar la distribución por estatus."
            onRetry={() => void refetch()}
            isRetrying={isFetching}
          />
        </div>
      ) : (
        <div className="space-y-3.5">
          {rows.map((row) => {
            const colors = COLOR_MAP[row.estatus] ?? COLOR_MAP[1];

            return (
              <div key={row.id}>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${colors.dot}`}
                    />
                    <span className="font-medium text-slate-600 dark:text-slate-300">
                      {row.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                      {row.amount}
                    </span>
                    <span className={`font-bold tabular-nums ${colors.text}`}>
                      {row.count}
                    </span>
                  </div>
                </div>

                <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    role="progressbar"
                    aria-valuenow={row.pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${row.label}: ${row.pct}%`}
                    className={`h-full rounded-full transition-all duration-700 ${colors.bar}`}
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {kpis && !isDefinitiveError && !isInitialError && (
        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-white/6 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-slate-400 dark:text-slate-500 uppercase tracking-wider font-bold">
              Total cotizaciones
            </span>
            <span className="text-sm font-bold tabular-nums text-slate-800 dark:text-white">
              {total.toLocaleString("es-MX")}
            </span>
          </div>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[11px] text-slate-400 dark:text-slate-500 uppercase tracking-wider font-bold">
              Importe total
            </span>
            <span className="text-sm font-bold font-mono text-right text-slate-800 dark:text-white">
              {formatCurrencyTotalsInline(getQuoteKpiAmounts(kpis))}
            </span>
          </div>
        </div>
      )}
    </section>
  );
};