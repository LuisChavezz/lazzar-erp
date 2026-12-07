"use client";

import { CheckCircleIcon, ClockIcon, ErrorIcon, InventariosIcon } from "@/src/components/Icons";
import KpiGrid, { type KpiItem } from "@/src/components/KpiGrid";
import { plural } from "@/src/utils/plural";
import type { StockMovementsResumen } from "../interfaces/stock-movements.interface";

const cantidad = (value: string) =>
  Number(value).toLocaleString("es-MX", { maximumFractionDigits: 4 });

const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/**
 * Tarjetas de Movimientos desde `GET /inventarios/movimientos/resumen/`: el
 * backend cuenta TODO el conjunto con los filtros y la búsqueda vigentes (no
 * solo la página), y "hoy" es su día de México. Aquí no se calcula nada que el
 * backend no mande.
 *
 * `resumen` `undefined` = cargando (o la primera carga falló): guiones, nunca
 * ceros que parezcan datos.
 *
 * El volumen viene por unidad de medida y NUNCA se suma entre unidades (metros
 * y piezas no se comparan): un renglón por unidad, en el orden del backend, y
 * `unidad: null` como "Sin unidad".
 */
export function StockMovementsStats({
  resumen,
  isFiltered,
  isError,
}: {
  resumen: StockMovementsResumen | undefined;
  isFiltered: boolean;
  isError: boolean;
}) {
  const r = resumen;
  const pending = isError ? "No disponible" : "Cargando…";
  const subLabel = isFiltered ? "Con los filtros aplicados" : undefined;
  const precision = r ? Number(r.precision) : 0;

  const items: KpiItem[] = [
    {
      label: "Movimientos hoy",
      value: r ? r.hoy.toLocaleString("es-MX") : "—",
      icon: ClockIcon,
      iconBgClass: "bg-sky-50 dark:bg-sky-500/10",
      iconClass: "text-sky-500",
      trendLabel: r ? `${percent(r.hoy, r.total)}% del total` : pending,
      status: "neutral",
      progress: r ? percent(r.hoy, r.total) : 0,
      subLabel,
    },
    {
      label: "Discrepancias",
      value: r ? r.ajustes.toLocaleString("es-MX") : "—",
      icon: ErrorIcon,
      iconBgClass: "bg-red-50 dark:bg-red-500/10",
      iconClass: "text-red-500",
      trendLabel: r ? `Ajustes · ${percent(r.ajustes, r.total)}% del total` : pending,
      status: r && r.ajustes > 0 ? "negative" : "positive",
      progress: r ? percent(r.ajustes, r.total) : 0,
      subLabel,
    },
    {
      label: "Volumen",
      value: !r ? (
        "—"
      ) : r.volumen.length === 0 ? (
        "0"
      ) : (
        <span className="block space-y-0.5">
          {r.volumen.map((v) => (
            <span key={v.unidad ?? "__sin_unidad__"} className="block text-base tabular-nums">
              {cantidad(v.cantidad)}{" "}
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {v.unidad ?? "Sin unidad"}
              </span>
            </span>
          ))}
        </span>
      ),
      stackTrend: true,
      icon: InventariosIcon,
      iconBgClass: "bg-amber-50 dark:bg-amber-500/10",
      iconClass: "text-amber-500",
      trendLabel: r ? `${r.total.toLocaleString("es-MX")} ${plural(r.total, "movimiento", "movimientos")}` : pending,
      status: "neutral",
      subLabel,
    },
    {
      label: "Precisión",
      value: r ? `${precision.toLocaleString("es-MX", { maximumFractionDigits: 2 })}%` : "—",
      icon: CheckCircleIcon,
      iconBgClass: "bg-emerald-50 dark:bg-emerald-500/10",
      iconClass: "text-emerald-500",
      trendLabel: r ? `${(r.total - r.ajustes).toLocaleString("es-MX")} de ${r.total.toLocaleString("es-MX")} sin ajuste` : pending,
      status: !r ? "neutral" : precision >= 95 ? "positive" : precision >= 80 ? "neutral" : "negative",
      progress: r ? precision : 0,
      subLabel,
    },
  ];

  return <KpiGrid items={items} />;
}
