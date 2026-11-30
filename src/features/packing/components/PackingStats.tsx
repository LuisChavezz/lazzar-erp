"use client";

import { ClipboardListIcon, BoxIcon, WeightIcon } from "@/src/components/Icons";
import KpiGrid, { type KpiItem } from "@/src/components/KpiGrid";
import type { PackingsKpis } from "../interfaces/packing.interface";
import { packingKpiTexts } from "../utils/packing.utils";

/**
 * KPIs de embarques desde `GET /wms/packings/kpis/`: cuentan todos los
 * embarques visibles sin los cancelados, no solo la página ni la búsqueda.
 * `kpis` `undefined` = cargando o sin respuesta: se muestran guiones.
 *
 * Cajas y peso son captura libre del operador: los títulos son neutros ("Peso
 * Total", no "Peso Verificado") y no llevan un estado positivo o negativo.
 */
export function PackingStats({ kpis }: { kpis: PackingsKpis | undefined }) {
  const texts = packingKpiTexts(kpis);

  const cards: KpiItem[] = [
    {
      label: "Total de Líneas Empacadas",
      value: texts.lineas,
      icon: ClipboardListIcon,
      iconBgClass: "bg-emerald-50 dark:bg-emerald-500/10",
      iconClass: "text-emerald-500",
      trendLabel: "Actividad registrada",
      status: "neutral",
    },
    {
      label: "Total de Cajas",
      value: texts.cajas,
      icon: BoxIcon,
      iconBgClass: "bg-amber-50 dark:bg-amber-500/10",
      iconClass: "text-amber-500",
      subLabel: "Captura libre del operador",
    },
    {
      label: "Peso Total",
      value: texts.peso,
      icon: WeightIcon,
      iconBgClass: "bg-amber-50 dark:bg-amber-500/10",
      iconClass: "text-amber-500",
      subLabel: "Captura libre del operador",
    },
  ];

  return <KpiGrid items={cards} />;
}
