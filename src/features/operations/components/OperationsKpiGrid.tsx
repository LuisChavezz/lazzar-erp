"use client";

import KpiGrid, { KpiItem } from "@/src/components/KpiGrid";
import { LoadingSkeleton } from "@/src/components/LoadingSkeleton";
import { KpiMutedValue } from "@/src/components/KpiCurrency";
import { CurrencyTotalsValue, showsCurrencyCodes } from "@/src/components/CurrencyTotalsValue";
import {
  PedidosIcon,
  CheckCircleIcon,
  TrendingUpIcon,
  ClockIcon,
} from "@/src/components/Icons";
import { useOperationsQuotes } from "../hooks/useOperationsQuotes";
import { useOperationsQuoteKpis } from "../hooks/useOperationsQuoteKpis";
import {
  AUTHORIZED_QUOTE_STATUS,
  PENDING_AUTHORIZATION_QUOTE_STATUS,
} from "@/src/features/quotes/utils/quoteStatusRules";
import {
  getQuoteKpiStatusAmounts,
  getQuoteKpiStatusCount,
} from "@/src/features/quotes/utils/quoteKpis";

const FORBIDDEN_REASON = "Sin permiso para ver estos indicadores";
const UNAVAILABLE_REASON = "No se pudieron cargar los indicadores";
const QUOTES_UNAVAILABLE_REASON = "No se pudieron cargar las cotizaciones";

/**
 * Indicadores del dashboard de Mesa de Control (EC-1043).
 *
 * - "Total Cotizaciones", "Autorizadas" e "Importe Autorizado" salen de
 *   `mesa-control/kpis/` (`useOperationsQuoteKpis`): los cinco estatus en el
 *   alcance de mesa. El listado `mesa-control/` solo trae los estatus 2 y 5,
 *   así que contarlas sobre él daba 0 fijo.
 * - "Por Autorizar" sigue saliendo del listado, como la cola de autorización.
 *
 * El importe va por moneda (`por_estatus[].por_moneda`) con el mismo criterio
 * que las tarjetas de CxC (`CurrencyTotalsValue`): nunca se suman monedas.
 * Si los KPIs fallan (o responden 403), sus tarjetas dicen "No disponible" y
 * la de "Por Autorizar" sigue funcionando.
 */
export const OperationsKpiGrid = () => {
  const {
    operationsQuotes,
    isLoading: isLoadingQuotes,
    isInitialError: isQuotesInitialError,
  } = useOperationsQuotes();
  const kpis = useOperationsQuoteKpis();

  const pending = operationsQuotes.filter(
    (operationsQuote) => operationsQuote.estatus === PENDING_AUTHORIZATION_QUOTE_STATUS
  ).length;

  const kpisUnavailableReason = kpis.isDefinitiveError
    ? FORBIDDEN_REASON
    : kpis.isInitialError
      ? UNAVAILABLE_REASON
      : undefined;
  const data = kpisUnavailableReason ? undefined : kpis.data;
  const total = data?.total ?? 0;
  const approved = data ? getQuoteKpiStatusCount(data, AUTHORIZED_QUOTE_STATUS) : 0;
  const approvedAmounts = data ? getQuoteKpiStatusAmounts(data, AUTHORIZED_QUOTE_STATUS) : [];

  /** Valor de una tarjeta de KPIs: "No disponible" si la consulta falló, "—" sin datos aún. */
  const kpiValue = (value: () => KpiItem["value"]): KpiItem["value"] => {
    if (kpisUnavailableReason) return <KpiMutedValue>No disponible</KpiMutedValue>;
    return data ? value() : "—";
  };

  const items: KpiItem[] = [
    {
      label: "Total Cotizaciones",
      value: kpiValue(() => total.toLocaleString("es-MX")),
      icon: PedidosIcon,
      iconBgClass: "bg-sky-50 dark:bg-sky-500/10",
      iconClass: "text-sky-500",
      subLabel: kpisUnavailableReason ?? "En todos los estatus",
      status: "neutral",
      progress: data ? 100 : 0,
    },
    {
      // Sale del listado (parcheado al instante por las acciones de mesa) y la
      // fila "Por Autorizar" de la distribución sale de `kpis/`: pueden diferir
      // hasta que `kpis/` se vuelve a pedir, y toda acción de mesa lo invalida.
      // Se acepta ese desfase breve (EC-1043).
      label: "Por Autorizar",
      // Si el listado nunca cargó, "0" se leería como una bandeja vacía.
      value: isQuotesInitialError ? <KpiMutedValue>No disponible</KpiMutedValue> : String(pending),
      icon: ClockIcon,
      iconBgClass: "bg-amber-50 dark:bg-amber-500/10",
      iconClass: "text-amber-500",
      subLabel: isQuotesInitialError ? QUOTES_UNAVAILABLE_REASON : "Requieren atención",
      status: isQuotesInitialError || pending > 0 ? "neutral" : "positive",
      progress:
        operationsQuotes.length > 0
          ? Math.round((pending / operationsQuotes.length) * 100)
          : 0,
      actionLabel: "Revisar",
      actionHref: "/operations/quotes",
    },
    {
      // Sin enlace: ninguna lista de Mesa de Control muestra las autorizadas
      // (`/operations/quotes` solo trae 2 y 5, y `/sales/quotes` pide otro
      // permiso y acota al vendedor).
      label: "Autorizadas",
      value: kpiValue(() => approved.toLocaleString("es-MX")),
      icon: CheckCircleIcon,
      iconBgClass: "bg-emerald-50 dark:bg-emerald-500/10",
      iconClass: "text-emerald-500",
      subLabel: kpisUnavailableReason ?? "Cotizaciones autorizadas",
      status: "positive",
      progress: total > 0 ? Math.round((approved / total) * 100) : 0,
    },
    {
      label: "Importe Autorizado",
      // Sin centavos, como las tarjetas de CxC: con centavos, un importe de
      // ocho cifras recorta el código de moneda en una tarjeta de 4 columnas.
      value: kpiValue(() => (
        <CurrencyTotalsValue totals={approvedAmounts} options={{ maximumFractionDigits: 0 }} />
      )),
      // Un bloque por moneda con su código: apilado, como en CxC.
      stackTrend: showsCurrencyCodes(approvedAmounts),
      icon: TrendingUpIcon,
      iconBgClass: "bg-violet-50 dark:bg-violet-500/10",
      iconClass: "text-violet-500",
      subLabel: kpisUnavailableReason ?? "Gran total por moneda",
      status: "positive",
      progress: data ? 100 : 0,
    },
  ];

  // Solo el listado: si `kpis/` tarda o reintenta, sus tarjetas muestran "—"
  // (`kpiValue`) y "Por Autorizar" no espera a una consulta de la que no depende.
  if (isLoadingQuotes) {
    return (
      <div
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4"
        role="status"
        aria-label="Cargando indicadores operativos"
      >
        {Array.from({ length: 4 }).map((_, i) => (
          <LoadingSkeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
    );
  }

  return <KpiGrid items={items} />;
};
