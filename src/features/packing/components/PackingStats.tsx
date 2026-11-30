"use client";

import { ClipboardListIcon, BoxIcon, WeightIcon } from "@/src/components/Icons";
import KpiGrid, { type KpiItem } from "@/src/components/KpiGrid";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import type { PackingsKpis } from "../interfaces/packing.interface";
import { packingKpiTexts } from "../utils/packing.utils";

interface PackingStatsProps {
  kpis: PackingsKpis | undefined;
  /** La consulta nunca cargó (`useGuardedQuery`). */
  isInitialError: boolean;
  isRetrying: boolean;
  onRetry: () => void;
}

/**
 * KPIs de embarques desde `GET /wms/packings/kpis/`: cuentan todos los
 * embarques visibles sin los cancelados, no solo la página ni la búsqueda.
 * Mientras cargan se muestran guiones; si la carga inicial falla, el aviso con
 * "Reintentar" en lugar de las tarjetas.
 *
 * Cajas y peso son captura libre del operador: los títulos son neutros ("Peso
 * Total", no "Peso Verificado") y no llevan un estado positivo o negativo.
 */
export function PackingStats({ kpis, isInitialError, isRetrying, onRetry }: PackingStatsProps) {
  if (isInitialError) {
    return (
      <SectionErrorNotice
        title="No se pudieron cargar los indicadores"
        message="El listado sigue disponible. Intenta de nuevo en unos momentos."
        onRetry={onRetry}
        isRetrying={isRetrying}
      />
    );
  }

  const texts = packingKpiTexts(kpis);

  const cards: KpiItem[] = [
    {
      label: "Total de Líneas Empacadas",
      value: texts.lineas,
      icon: ClipboardListIcon,
      iconBgClass: "bg-emerald-50 dark:bg-emerald-500/10",
      iconClass: "text-emerald-500",
      // Sin cifra no hay actividad que afirmar.
      trendLabel: kpis ? "Actividad registrada" : undefined,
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
