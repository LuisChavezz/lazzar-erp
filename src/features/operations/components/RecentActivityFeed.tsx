"use client";

import { useMemo } from "react";
import Link from "next/link";
import { capitalize } from "@/src/utils/capitalize";
import { getQuoteClienteLabel } from "@/src/features/quotes/utils/quoteClienteLabel";
import { LoadingSkeleton } from "@/src/components/LoadingSkeleton";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { HistoryIcon, ChevronRightIcon } from "@/src/components/Icons";
import {
  formatQuoteAmountOrDash,
  formatQuoteDateTime as formatOperationsQuoteDateTime,
} from "@/src/features/quotes/utils/quoteDetailsFormatters";
import {
  getStatusStyles as getOperationsQuoteStatusStyles,
} from "@/src/features/quotes/utils/getStatusStyle";
import { getQuoteStatusConfig } from "@/src/features/quotes/constants/quoteStatus";
import { PENDING_AUTHORIZATION_QUOTE_STATUS } from "@/src/features/quotes/utils/quoteStatusRules";
import { useOperationsQuotes } from "../hooks/useOperationsQuotes";

// ─── Máximo de ítems en el feed ───────────────────────────────────────────────
const MAX_ITEMS = 8;

// ─── Indicador por estatus ───────────────────────────────────────────────────
// El color sale de `QUOTE_STATUS_CONFIG` (mismo punto que el tablero); solo
// "Por Autorizar" late, para llamar la atención sobre lo pendiente.
const getActivityDot = (estatus: number) =>
  `${getQuoteStatusConfig(estatus)?.dot ?? "bg-slate-400"}${estatus === PENDING_AUTHORIZATION_QUOTE_STATUS ? " animate-pulse" : ""}`;

// ─── Componente ───────────────────────────────────────────────────────────────
export const RecentActivityFeed = () => {
  const { operationsQuotes, isLoading, isInitialError, refetch, isFetching } = useOperationsQuotes();

  const recentOperationsQuotes = useMemo(
    () =>
      [...operationsQuotes]
        .sort((firstOperationsQuote, secondOperationsQuote) => {
          const firstTime = new Date(
            firstOperationsQuote.updated_at ?? firstOperationsQuote.created_at
          ).getTime();
          const secondTime = new Date(
            secondOperationsQuote.updated_at ?? secondOperationsQuote.created_at
          ).getTime();
          return secondTime - firstTime;
        })
        .slice(0, MAX_ITEMS),
    [operationsQuotes]
  );

  return (
    <section
      className="bg-white dark:bg-black border border-slate-200 dark:border-white/10 rounded-xl shadow-sm overflow-hidden flex flex-col"
      aria-label="Actividad reciente de cotizaciones operativas"
    >
      {/* ── Encabezado ──────────────────────────────────────────────────── */}
      <div className="px-6 py-5 border-b border-slate-100 dark:border-white/10 flex items-center justify-between bg-slate-50/50 dark:bg-white/2 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-1.5 rounded-md bg-sky-100 dark:bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <HistoryIcon className="w-4 h-4" />
          </div>
          <h3 className="font-bold text-slate-800 dark:text-white text-sm">
            Actividad Reciente
          </h3>
        </div>
        <Link
          href="/operations/quotes"
          className="text-xs text-sky-600 hover:text-sky-500 font-bold uppercase tracking-wider transition-colors flex items-center gap-1 group"
          aria-label="Ver todas las cotizaciones operativas"
        >
          Ver todas
          <ChevronRightIcon className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>

      {/* ── Contenido ────────────────────────────────────────────────────── */}
      {isLoading ? (
        <div className="flex-1 p-4 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <LoadingSkeleton key={i} className="h-12 rounded-lg" />
          ))}
        </div>
      ) : isInitialError ? (
        // El listado nunca cargó: una tabla vacía se leería como "sin actividad".
        <SectionErrorNotice
          variant="inline"
          className="px-6 py-10"
          message="No se pudieron cargar las cotizaciones."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : (
        <div className="flex-1 overflow-x-auto">
          <table className="w-full text-sm text-left min-w-140">
            <thead className="text-[10px] uppercase tracking-wider font-bold text-slate-400 bg-slate-50/50 dark:bg-white/2 border-b border-slate-100 dark:border-white/10">
              <tr>
                <th className="px-6 py-3 font-semibold">Cotización</th>
                <th className="px-6 py-3 font-semibold">Cliente</th>
                <th className="px-6 py-3 font-semibold">Estatus</th>
                <th className="px-6 py-3 font-semibold text-right">Importe</th>
                <th className="px-6 py-3 font-semibold text-right">Actualización</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/6">
              {recentOperationsQuotes.map((operationsQuote) => {
                const statusClass = getOperationsQuoteStatusStyles(
                  operationsQuote
                );
                const dot = getActivityDot(operationsQuote.estatus);

                return (
                  <tr
                    key={operationsQuote.id}
                    className="group hover:bg-slate-50/60 dark:hover:bg-white/2 transition-colors"
                  >
                    {/* ID */}
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />
                        <span className="text-xs font-bold tracking-widest text-slate-500 dark:text-slate-400 uppercase">
                          #{String(operationsQuote.id).padStart(5, "0")}
                        </span>
                      </div>
                    </td>

                    {/* Cliente */}
                    <td className="px-6 py-3.5 max-w-48">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate group-hover:text-sky-600 dark:group-hover:text-sky-400 transition-colors">
                        {getQuoteClienteLabel(operationsQuote)}
                      </p>
                      {operationsQuote.oc && (
                        <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                          OC: {operationsQuote.oc}
                        </p>
                      )}
                    </td>

                    {/* Estatus */}
                    <td className="px-6 py-3.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold ${statusClass}`}
                      >
                        {capitalize(operationsQuote.estatus_label)}
                      </span>
                    </td>

                    {/* Importe */}
                    <td className="px-6 py-3.5 text-right">
                      <span className="text-xs font-bold font-mono text-slate-700 dark:text-slate-200">
                        {formatQuoteAmountOrDash(operationsQuote.gran_total, operationsQuote.moneda_codigo)}
                      </span>
                    </td>

                    {/* Fecha */}
                    <td className="px-6 py-3.5 text-right">
                      <span className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                        {formatOperationsQuoteDateTime(
                          operationsQuote.updated_at ?? operationsQuote.created_at,
                          "d MMM HH:mm"
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
