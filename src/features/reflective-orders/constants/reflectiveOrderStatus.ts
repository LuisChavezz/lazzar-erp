import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { ReflectiveOrderStatus } from "../interfaces/reflective-order.interface";

/**
 * Colores y etiquetas por estatus de una orden de reflejante
 * (`OrdenesReflejante.EstatusReflejante`, 1-7).
 *
 * Las etiquetas son las del backend (verificadas en el enum del modelo y en la
 * descripción de `EstatusReflejanteEnum` del esquema OpenAPI desplegado), con
 * los ACENTOS que el enum de Python omite: "Preparacion" → "Preparación",
 * "Revision" → "Revisión". Es copia de UI en español, no un valor de contrato;
 * mismo criterio ya aplicado en `EMBROIDERY_STATUS_CONFIG`.
 *
 * OJO: el `3` es "Aplicando", NO "Bordando" — reflejante y bordado tienen
 * enums gemelos en forma pero distintos en etiquetas. No se comparten configs.
 *
 * Toda orden nace en `1` (Pendiente) y avanza desde su ficha de detalle con el
 * `PATCH` de nucleo-erp #755 (ver `WorkOrderStatusSelect`); los 7 valores
 * llegan en la práctica. La tabla todavía no ofrece filtro por estatus.
 *
 * El objeto intermedio con llaves numéricas obliga a TypeScript a exigir las 7
 * entradas (`satisfies`); lo exportado se tipa `Record<string, …>` porque
 * `StatusBadge` recibe el estatus ya convertido a string.
 */
const STATUS_BY_CODE = {
  1: {
    label: "Pendiente",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  2: {
    label: "Preparación",
    cls: "bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/10 dark:text-fuchsia-400",
    dot: "bg-fuchsia-500",
  },
  3: {
    label: "Aplicando",
    cls: "bg-lime-50 text-lime-700 dark:bg-lime-500/10 dark:text-lime-400",
    dot: "bg-lime-500",
  },
  4: {
    label: "Revisión",
    cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400",
    dot: "bg-violet-500",
  },
  5: {
    label: "Finalizado",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  6: {
    label: "Detenido",
    cls: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400",
    dot: "bg-orange-500",
  },
  7: {
    label: "Cancelado",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
    dot: "bg-rose-500",
  },
} satisfies Record<ReflectiveOrderStatus, StatusBadgeConfigEntry>;

export const REFLECTIVE_ORDER_STATUS_CONFIG: Record<string, StatusBadgeConfigEntry> =
  STATUS_BY_CODE;

/** Badge neutro para estatus fuera de 1-7, rotulado con lo que mande el backend. */
const NEUTRAL_STATUS_CFG: StatusBadgeConfigEntry = {
  cls: "bg-slate-100 text-slate-600 dark:bg-slate-500/10 dark:text-slate-400",
  dot: "bg-slate-400",
};

/**
 * Entrada de badge para un estatus concreto: el COLOR sale del mapa local
 * (indexado por el entero `estatus_reflejante`) y la ETIQUETA también cuando el
 * código está en 1-7. `estatus_reflejante_display` del backend solo entra como
 * RESPALDO —para códigos fuera de 1-7 que este mapa no cubre—, porque el enum de
 * Python omite acentos y preferirlo dejaría las etiquetas acentuadas de aquí
 * como código muerto. El entero crudo es el último recurso. Mismo patrón que
 * `productionOrderStatusEntry`.
 */
export const reflectiveStatusEntry = (
  estatus: number,
  display?: string | null,
): StatusBadgeConfigEntry => {
  const base = REFLECTIVE_ORDER_STATUS_CONFIG[String(estatus)] ?? NEUTRAL_STATUS_CFG;
  return { ...base, label: base.label || display?.trim() || String(estatus) };
};

/**
 * Etiquetas de `cobertura_completa`: ¿esta orden sola cubre el 100% de lo que el
 * pedido contrató de reflejante?
 *
 * Se indexa por el booleano convertido a string, no por un código, porque eso es
 * lo que manda el backend. "Parcial" NO es un estado de error —desde que se
 * pueden crear varias OR por pedido es el caso esperado—, así que va en un tono
 * informativo (sky) y no en ámbar/rojo de advertencia; "Completa" reutiliza el
 * verde que ya significa "terminado" en `REFLECTIVE_ORDER_STATUS_CONFIG`.
 *
 * Mismos colores y etiquetas que `EMBROIDERY_COVERAGE_CONFIG`, y a propósito:
 * es el mismo concepto en el mismo dominio y leído por los mismos usuarios; un
 * verde distinto para "Completa" según el módulo solo obligaría a re-aprender el
 * código de color.
 */
export const REFLECTIVE_ORDER_COVERAGE_CONFIG: Record<string, StatusBadgeConfigEntry> = {
  true: {
    label: "Completa",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  false: {
    label: "Parcial",
    cls: "bg-purple-50 text-purple-700 dark:bg-purple-500/10 dark:text-purple-400",
    dot: "bg-purple-500",
  },
};
