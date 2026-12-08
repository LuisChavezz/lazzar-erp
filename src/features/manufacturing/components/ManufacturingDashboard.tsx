"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { hasPermission } from "@/src/utils/permissions";
import { plural } from "@/src/utils/plural";
import { ModuleSectionsGrid } from "@/src/components/ModuleSectionsGrid";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import {
  ProduccionIcon,
  FactoryIcon,
  ScissorsIcon,
  SliceIcon,
  RulerIcon,
  CheckCircleIcon,
  ErrorIcon,
  ExclamationTriangleIcon,
  TrendingUpIcon,
  ChevronRightIcon,
} from "@/src/components/Icons";
import type { ProductionOrderListItem } from "@/src/features/production-orders/interfaces/production-order.interface";
import { productionOrderStatusEntry } from "@/src/features/production-orders/constants/productionOrderStatus";
import {
  getEmbroideryModuleMetrics,
  getProductionOrderMetrics,
  getServiceOrderModuleMetrics,
  productionOrderModuleMetrics,
  type ModuleCardMetrics,
  type ProductionOrderMetrics,
} from "../utils/manufacturingDashboardMetrics";
import {
  useOrderStatusSummary,
  useRecentProductionOrders,
  useStoppedProductionOrders,
} from "../hooks/useManufacturingDashboardData";
import type { OrderStatusSummary } from "../interfaces/orderStatusSummary.interface";
import { productionOrderDetailPath } from "@/src/constants/workOrderRoutes";

// ── Sub-componentes reutilizables ─────────────────────────────────────────────

/** Tarjeta KPI hero — mismo patrón que PurchaseOrderDashboard */
function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  iconBg,
  iconText,
  accentColor,
  progress,
  badge,
  badgeCls,
  href,
  unavailable = false,
}: {
  label: string;
  value: number | string;
  sub?: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  iconBg: string;
  iconText: string;
  accentColor: string;
  progress?: number;
  badge?: string;
  badgeCls?: string;
  /** Lista a la que lleva la tarjeta; toda la tarjeta es el enlace. */
  href?: string;
  /**
   * Sin cifras (cargando o error): el pie dice "—" en vez de un porcentaje,
   * que se leería como dato real junto a un valor "—".
   */
  unavailable?: boolean;
}) {
  const pct = unavailable
    ? 0
    : typeof progress === "number"
      ? Math.max(0, Math.min(100, progress))
      : 100;
  const Wrapper = href ? Link : "div";

  // Diseño compacto en una fila: insignia del ícono a la izquierda y, a su
  // lado, la cifra grande con su etiqueta; el detalle y el porcentaje abajo.
  // Antes la etiqueta y el ícono iban en una fila propia y el valor en otra,
  // lo que dejaba la tarjeta alta y con mucho aire vacío.
  return (
    <Wrapper
      href={href as string}
      className="group relative block overflow-hidden rounded-xl bg-white dark:bg-black border border-slate-200 dark:border-white/10 px-4 py-3.5 shadow-sm hover:shadow-lg hover:-translate-y-0.5 hover:border-slate-300 dark:hover:border-white/20 transition-all duration-300"
    >
      {/* Acento del color del indicador: siempre visible, más intenso al pasar el cursor */}
      <div
        className={`absolute inset-x-0 top-0 h-0.5 bg-linear-to-r from-transparent via-current to-transparent opacity-50 group-hover:opacity-100 transition-opacity ${accentColor}`}
      />
      <div className="flex items-center gap-3">
        <div className={`grid place-items-center w-11 h-11 shrink-0 rounded-xl ${iconBg} ${iconText}`}>
          <Icon className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <div className="flex items-baseline gap-2">
            <h3 className="text-2xl font-bold leading-tight text-slate-900 dark:text-white tracking-tight tabular-nums">
              {value}
            </h3>
            {badge && (
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${badgeCls}`}>
                {badge}
              </span>
            )}
          </div>
        </div>
        {href && (
          <ChevronRightIcon
            className="w-4 h-4 shrink-0 text-slate-300 dark:text-slate-600 group-hover:text-sky-500 group-hover:translate-x-0.5 transition-all"
            aria-hidden="true"
          />
        )}
      </div>
      <div className="mt-3 flex items-center gap-2">
        <div className={`h-1 flex-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden ${accentColor}`}>
          <div className="h-full bg-current rounded-full transition-all duration-700" style={{ width: `${pct}%` }} />
        </div>
        <span className="shrink-0 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
          {sub ? `${sub} · ` : ""}
          {unavailable ? "—" : `${Math.round(pct)}%`}
        </span>
      </div>
    </Wrapper>
  );
}

/**
 * Estado de una fuente del dashboard. `loading` cubre también una consulta
 * pausada (sin conexión) y `error` solo el error de carga INICIAL: un refetch
 * fallido con datos en caché sigue `ready` con los últimos datos buenos (y su
 * toast). Fuera de `ready` las cifras se pintan con guiones —un `0` se leería
 * como "no hay órdenes"— y no hay enlaces: solo "Reintentar" en `error`.
 */
type SourceStatus = "loading" | "error" | "ready";

interface SourceState<T> {
  data: T | undefined;
  status: SourceStatus;
  retry: () => void;
  isRetrying: boolean;
}

const sourceState = <T,>(query: {
  data: T | undefined;
  hasLoaded: boolean;
  isInitialError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}): SourceState<T> => ({
  data: query.data,
  status: query.hasLoaded && query.data !== undefined ? "ready" : query.isInitialError ? "error" : "loading",
  retry: () => void query.refetch(),
  isRetrying: query.isFetching,
});

/** Tarjeta de sub-módulo con enlace y mini-estadísticas */
function ModuleCard({
  href,
  icon: Icon,
  iconBg,
  iconText,
  title,
  metrics,
  status,
  onRetry,
  isRetrying,
}: {
  href: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  iconBg: string;
  iconText: string;
  title: string;
  /** `null` fuera de `ready`. */
  metrics: ModuleCardMetrics | null;
  status: SourceStatus;
  onRetry: () => void;
  isRetrying: boolean;
}) {
  const { total = 0, activas = 0, completas = 0, alertas = 0 } = metrics ?? {};
  const isReady = status === "ready" && metrics !== null;
  const pctCompletas = total > 0 ? Math.round((completas / total) * 100) : 0;
  const fmt = (value: number) => (isReady ? String(value) : "—");
  const cardCls =
    "relative flex flex-col gap-3 rounded-xl bg-white dark:bg-black border border-slate-200 dark:border-white/10 p-4 shadow-sm";

  const header = (
    <>
      {/* Encabezado */}
      <div className="flex items-start justify-between">
        <div className={`p-2 rounded-lg ${iconBg} ${iconText} shadow-[0_0_12px_rgba(15,23,42,0.06)]`}>
          <Icon className="w-4 h-4" aria-hidden="true" />
        </div>
        {isReady && (
          <ChevronRightIcon
            className="w-4 h-4 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400 group-hover:translate-x-0.5 transition-all duration-200"
          />
        )}
      </div>

      {/* Título + total */}
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-tight mb-0.5">
          {title}
        </p>
        <span className={`text-2xl font-black tabular-nums tracking-tight font-mono ${iconText}`}>
          {fmt(total)}
        </span>
        <span className="text-xs text-slate-400 dark:text-slate-500 ml-1">órdenes</span>
      </div>
    </>
  );

  if (status === "error") {
    return (
      <div className={cardCls}>
        {header}
        <SectionErrorNotice
          variant="inline"
          className="py-1"
          message="No se pudieron cargar las cifras."
          onRetry={onRetry}
          isRetrying={isRetrying}
        />
      </div>
    );
  }

  const stats = (
    <>
      {/* Mini-estadísticas */}
      <div className="grid grid-cols-3 gap-1 text-center">
        <div className="rounded-lg bg-sky-50 dark:bg-sky-500/10 px-1 py-1.5">
          <p className="text-sm font-bold tabular-nums text-sky-600 dark:text-sky-400 leading-none">{fmt(activas)}</p>
          <p className="text-[9px] text-slate-400 dark:text-slate-500 mt-0.5 font-semibold uppercase tracking-wide">Activas</p>
        </div>
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-500/10 px-1 py-1.5">
          <p className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400 leading-none">{fmt(completas)}</p>
          <p className="text-[9px] text-slate-400 dark:text-slate-500 mt-0.5 font-semibold uppercase tracking-wide">Completadas</p>
        </div>
        <div className={`rounded-lg px-1 py-1.5 ${isReady && alertas > 0 ? "bg-red-50 dark:bg-red-500/10" : "bg-slate-50 dark:bg-slate-500/10"}`}>
          <p className={`text-sm font-bold tabular-nums leading-none ${isReady && alertas > 0 ? "text-red-600 dark:text-red-400" : "text-slate-400 dark:text-slate-500"}`}>
            {fmt(alertas)}
          </p>
          <p className="text-[9px] text-slate-400 dark:text-slate-500 mt-0.5 font-semibold uppercase tracking-wide">Alertas</p>
        </div>
      </div>

      {/* Barra de progreso hacia completadas */}
      <div>
        <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-500 rounded-full transition-all duration-700"
            style={{ width: isReady ? `${pctCompletas}%` : "0%" }}
          />
        </div>
        <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 font-semibold">
          {isReady ? `${pctCompletas}% completadas` : "Cargando…"}
        </p>
      </div>
    </>
  );

  if (!isReady) {
    return (
      <div className={cardCls} aria-busy="true">
        {header}
        {stats}
      </div>
    );
  }

  return (
    <Link
      href={href}
      className={`group ${cardCls} hover:shadow-lg hover:border-slate-300 dark:hover:border-white/20 transition-all duration-300`}
    >
      {header}
      {stats}
    </Link>
  );
}

/** Fila de una OP (panel de alertas y "Últimas órdenes"): folio + estatus real. */
function OrderRow({ order }: { order: ProductionOrderListItem }) {
  const status = productionOrderStatusEntry(order.estatus_op, order.estatus_op_display);

  return (
    <Link
      href={productionOrderDetailPath(order.op_id)}
      title="Ver detalle"
      className="group flex items-center gap-3 -mx-2 px-2 py-2.5 rounded-lg border-b border-slate-100 dark:border-white/5 last:border-0 hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${status.dot}`} aria-hidden="true" />
      <p className="flex-1 min-w-0 text-xs font-semibold text-slate-700 dark:text-slate-200 font-mono truncate group-hover:text-sky-600 dark:group-hover:text-sky-400">
        {order.folio_op}
      </p>
      <span className={`shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded ${status.cls}`}>
        {status.label}
      </span>
      <ChevronRightIcon
        className="w-3.5 h-3.5 shrink-0 text-slate-300 dark:text-slate-600 group-hover:text-sky-500 group-hover:translate-x-0.5 transition-all"
        aria-hidden="true"
      />
    </Link>
  );
}

/** Barra de distribución horizontal — para el gráfico de estatus */
function DistBar({
  label,
  count,
  total,
  dotCls,
  labelCls,
}: {
  label: string;
  count: number;
  total: number;
  dotCls: string;
  /** Clases del badge del estatus (`PRODUCTION_ORDER_STATUS_CONFIG`). */
  labelCls: string;
}) {
  const pct = total > 0 ? (count / total) * 100 : 0;

  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-1.5 w-40 shrink-0">
        <span className={`w-2 h-2 rounded-full shrink-0 ${dotCls}`} aria-hidden="true" />
        <span className={`text-[11px] font-semibold truncate rounded px-1.5 py-0.5 ${labelCls}`}>{label}</span>
      </div>
      <div className="flex-1 h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden relative">
        <div
          className={`h-full rounded-full transition-all duration-700 ${dotCls} opacity-80`}
          style={{ width: `${pct}%` }}
        />
        {count > 0 && (
          <span className="absolute inset-y-0 left-2 flex items-center text-[9px] font-bold text-white/90 leading-none tabular-nums">
            {count}
          </span>
        )}
      </div>
      <span className="w-8 text-right text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
        {count}
      </span>
    </div>
  );
}

// ── Datos ─────────────────────────────────────────────────────────────────────

// Cada `resumen/` se consulta SOLO si el usuario tiene el permiso de lectura de
// su sección (`R-PRODUCCION-OP`, `-OB`, `-OR`, `-CM`, el mismo que pide el
// backend): estos componentes se montan únicamente en ese caso, así que sin
// permiso no sale la petición. Las llaves y el refresco están en
// `useManufacturingDashboardData`.

function WithOrderSummary({
  section,
  children,
}: {
  section: "op" | "ob";
  children: (state: SourceState<OrderStatusSummary>) => ReactNode;
}) {
  return children(sourceState(useOrderStatusSummary(section)));
}

/**
 * Tarjeta de un módulo de servicio (Corte de Manga, Reflejante) con su propio
 * `resumen/`. Solo se monta con el permiso de su sección.
 */
function ServiceOrderModuleCard({
  section,
  ...card
}: {
  section: "or" | "ocm";
  href: string;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
  iconBg: string;
  iconText: string;
  title: string;
}) {
  const summary = sourceState(useOrderStatusSummary(section));
  return (
    <ModuleCard
      {...card}
      metrics={summary.status === "ready" && summary.data ? getServiceOrderModuleMetrics(summary.data) : null}
      status={summary.status}
      onRetry={summary.retry}
      isRetrying={summary.isRetrying}
    />
  );
}

/** Enlace "Ver todas…" de los paneles de OPs; solo con los datos cargados. */
function SeeAllLink({ children }: { children: ReactNode }) {
  return (
    <Link
      href="/manufacturing/production-orders"
      className="mt-3 flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors"
    >
      {children}
      <ChevronRightIcon className="w-3 h-3" />
    </Link>
  );
}

/**
 * Panel "Órdenes en alerta": todas las OPs detenidas. Su consulta sale en
 * paralelo con los resúmenes y el panel se pinta solo si trae filas (como
 * antes, sin detenidas no hay panel). Mientras carga no se pinta nada; si
 * falla, el panel aparece solo con "Reintentar".
 */
function StoppedOrdersPanel() {
  const stopped = sourceState(useStoppedProductionOrders());
  if (stopped.status === "loading") return null;
  if (stopped.status === "ready" && (stopped.data?.length ?? 0) === 0) return null;
  return (
    <div className="rounded-xl bg-white dark:bg-black border border-red-200 dark:border-red-500/20 p-4 shadow-sm">
      <div className="flex items-center gap-2 mb-3">
        <ErrorIcon className="w-4 h-4 text-red-500 shrink-0" />
        <div>
          <h3 className="text-sm font-bold text-slate-800 dark:text-white">Órdenes en alerta</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Órdenes detenidas</p>
        </div>
      </div>
      {stopped.status === "error" || !stopped.data ? (
        <SectionErrorNotice
          variant="inline"
          className="py-2"
          message="No se pudieron cargar las órdenes detenidas."
          onRetry={stopped.retry}
          isRetrying={stopped.isRetrying}
        />
      ) : (
        <>
          <div>
            {stopped.data.map((o) => (
              <OrderRow key={o.op_id} order={o} />
            ))}
          </div>
          <SeeAllLink>Ver todas</SeeAllLink>
        </>
      )}
    </div>
  );
}

/** Panel "Últimas órdenes": las 5 OPs más recientes por fecha de inicio. */
function RecentOrdersPanel() {
  const recent = sourceState(useRecentProductionOrders());
  return (
    <div className="rounded-xl bg-white dark:bg-black border border-slate-200 dark:border-white/10 p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800 dark:text-white">Últimas órdenes</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">Más recientes por fecha de inicio</p>
        </div>
        <TrendingUpIcon className="w-4 h-4 text-slate-300 dark:text-slate-600" />
      </div>
      {recent.status === "error" ? (
        <SectionErrorNotice
          variant="inline"
          className="py-2"
          message="No se pudieron cargar las últimas órdenes."
          onRetry={recent.retry}
          isRetrying={recent.isRetrying}
        />
      ) : recent.status === "loading" || !recent.data ? (
        <p className="py-2.5 text-xs text-slate-400" aria-busy="true">—</p>
      ) : (
        <>
          {recent.data.length === 0 ? (
            <p className="py-2.5 text-xs text-slate-400">Sin órdenes</p>
          ) : (
            recent.data.map((o) => <OrderRow key={o.op_id} order={o} />)
          )}
          <SeeAllLink>Ver todas las OPs</SeeAllLink>
        </>
      )}
    </div>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────

/**
 * Dashboard de Producción, con el `resumen/` por estatus de cada sección
 * (EC-1047) en vez de los listados completos. Cada bloque depende del permiso
 * de su sección: sin `R-PRODUCCION-OP` no hay ningún bloque de OP (ni se
 * consulta su resumen) y las OPs no suman a los totales; lo mismo con
 * `R-PRODUCCION-OB` para bordado. Sin ninguno de los dos se muestra el índice
 * del módulo por sub-grupos (`ModuleSectionsGrid`).
 */
export function ManufacturingDashboard() {
  const { data: session } = useSession();
  const canViewProductionOrders = hasPermission("R-PRODUCCION-OP", session?.user);
  const canViewEmbroideryOrders = hasPermission("R-PRODUCCION-OB", session?.user);

  if (canViewProductionOrders && canViewEmbroideryOrders) {
    return (
      <WithOrderSummary section="op">
        {(op) => <WithOrderSummary section="ob">{(ob) => <DashboardContent op={op} ob={ob} />}</WithOrderSummary>}
      </WithOrderSummary>
    );
  }
  if (canViewProductionOrders) {
    return <WithOrderSummary section="op">{(op) => <DashboardContent op={op} />}</WithOrderSummary>;
  }
  if (canViewEmbroideryOrders) {
    return <WithOrderSummary section="ob">{(ob) => <DashboardContent ob={ob} />}</WithOrderSummary>;
  }
  // Sin ningún bloque visible, en vez de una página vacía: el índice del módulo
  // por sub-grupos, igual que el landing de Finanzas y Capital Humano.
  return <ModuleSectionsGrid moduleKey="manufacturing" />;
}

/**
 * Cuerpo del dashboard. `op`/`ob` ausentes = el usuario no tiene ese permiso:
 * sus bloques no se pintan y no suman a los totales.
 */
function DashboardContent({
  op,
  ob,
}: {
  op?: SourceState<OrderStatusSummary>;
  ob?: SourceState<OrderStatusSummary>;
}) {
  const { data: session } = useSession();
  const canViewCorteManga = hasPermission("R-PRODUCCION-CM", session?.user);
  const canViewReflective = hasPermission("R-PRODUCCION-OR", session?.user);
  const opReady = op?.status === "ready" && op.data !== undefined;
  const obReady = ob?.status === "ready" && ob.data !== undefined;
  const opMetrics: ProductionOrderMetrics | null = opReady && op.data ? getProductionOrderMetrics(op.data) : null;
  const obModule: ModuleCardMetrics | null = obReady && ob.data ? getEmbroideryModuleMetrics(ob.data) : null;
  const opModule = opMetrics ? productionOrderModuleMetrics(opMetrics) : null;
  const opUnavailable = op !== undefined && !opReady;

  // Totales consolidados: solo los bloques visibles, sin canceladas (OP 7,
  // OB 8). Si alguna fuente incluida no se pudo cargar, el total no se conoce.
  const totalsUnavailable = opUnavailable || (ob !== undefined && !obReady);
  const totalCounted = (opModule?.total ?? 0) + (obModule?.total ?? 0);
  const totalActive = (opModule?.activas ?? 0) + (obModule?.activas ?? 0);
  const totalAlerts = (opModule?.alertas ?? 0) + (obModule?.alertas ?? 0);

  const fmt = (value: number, isUnavailable: boolean) => (isUnavailable ? "—" : value);
  const pctOf = (count: number, base: number) => (base > 0 ? (count / base) * 100 : 0);
  // Fuera de `ready` las tarjetas no llevan a ningún lado (sin enlaces en carga o error).
  const opHref = opUnavailable ? undefined : "/manufacturing/production-orders";
  const stoppedCount = opMetrics?.stopped ?? 0;

  const totals = (
    <div className="grid grid-cols-3 gap-3 text-center">
      {[
        { label: "Total OP + OB", value: totalCounted, cls: "text-slate-700 dark:text-slate-200" },
        { label: "Activas", value: totalActive, cls: "text-sky-600 dark:text-sky-400" },
        {
          label: "Alertas",
          value: totalAlerts,
          cls: !totalsUnavailable && totalAlerts > 0 ? "text-red-600 dark:text-red-400" : "text-slate-400",
        },
      ].map(({ label, value, cls }) => (
        <div key={label} className="rounded-lg bg-slate-50 dark:bg-white/5 py-2 px-1">
          <p className={`text-lg font-black tabular-nums font-mono ${cls}`}>{fmt(value, totalsUnavailable)}</p>
          <p className="text-[10px] text-slate-400 dark:text-slate-500 font-semibold uppercase tracking-wide mt-0.5">{label}</p>
        </div>
      ))}
    </div>
  );

  return (
    <div className="space-y-6">

      {/* ── KPIs principales (OP) ────────────────────────────────────────── */}
      {op && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard
            label="OPs Activas"
            href={opHref}
            unavailable={opUnavailable}
            value={fmt(opMetrics?.active ?? 0, opUnavailable)}
            sub="Órdenes en curso"
            icon={ProduccionIcon}
            iconBg="bg-sky-50 dark:bg-sky-500/10"
            iconText="text-sky-500"
            accentColor="text-sky-500"
            progress={opMetrics ? pctOf(opMetrics.active, opMetrics.counted) : 0}
            badge="Activas"
            badgeCls="text-sky-500 bg-sky-50 dark:bg-sky-500/10"
          />
          <KpiCard
            label="En Producción"
            href={opHref}
            unavailable={opUnavailable}
            value={fmt(opMetrics?.inProduction ?? 0, opUnavailable)}
            sub="Órdenes en piso"
            icon={FactoryIcon}
            iconBg="bg-violet-50 dark:bg-violet-500/10"
            iconText="text-violet-500"
            accentColor="text-violet-500"
            progress={opMetrics ? pctOf(opMetrics.inProduction, opMetrics.counted) : 0}
          />
          <KpiCard
            label="Alertas"
            href={opHref}
            unavailable={opUnavailable}
            value={fmt(stoppedCount, opUnavailable)}
            sub="detenidas"
            icon={ExclamationTriangleIcon}
            iconBg={stoppedCount > 0 ? "bg-red-50 dark:bg-red-500/10" : "bg-slate-50 dark:bg-slate-500/10"}
            iconText={stoppedCount > 0 ? "text-red-500" : "text-slate-400"}
            accentColor={stoppedCount > 0 ? "text-red-500" : "text-slate-400"}
            progress={opMetrics ? pctOf(stoppedCount, opMetrics.counted) : 0}
          />
          <KpiCard
            label="Completadas"
            href={opHref}
            unavailable={opUnavailable}
            value={fmt(opMetrics?.completed ?? 0, opUnavailable)}
            icon={CheckCircleIcon}
            iconBg="bg-emerald-50 dark:bg-emerald-500/10"
            iconText="text-emerald-500"
            accentColor="text-emerald-500"
            progress={opMetrics ? pctOf(opMetrics.completed, opMetrics.counted) : 0}
          />
        </div>
      )}

      {/* ── Grid central: módulos (2/3) + panel de OPs (1/3) ─────────────── */}
      {/* Sin OP no hay panel derecho: los módulos ocupan todo el ancho. */}
      <div className={`grid grid-cols-1 gap-6 items-start ${op ? "xl:grid-cols-3" : ""}`}>

        {/* Módulos de producción */}
        <div className={`space-y-4 ${op ? "xl:col-span-2" : ""}`}>
          <div
            // Tres tarjetas, en una fila; dos o cuatro, en pares (2x2).
            className={`grid grid-cols-1 sm:grid-cols-2 gap-4 ${
              [op, ob, canViewCorteManga, canViewReflective].filter(Boolean).length === 3
                ? "lg:grid-cols-3"
                : ""
            }`}
          >
            {op && (
              <ModuleCard
                href="/manufacturing/production-orders"
                icon={ProduccionIcon}
                iconBg="bg-sky-50 dark:bg-sky-500/10"
                iconText="text-sky-500"
                title="Órdenes de Producción"
                metrics={opModule}
                status={op.status}
                onRetry={op.retry}
                isRetrying={op.isRetrying}
              />
            )}
            {ob && (
              <ModuleCard
                href="/manufacturing/embroidery"
                icon={ScissorsIcon}
                iconBg="bg-fuchsia-50 dark:bg-fuchsia-500/10"
                iconText="text-fuchsia-500"
                title="Órdenes de Bordado"
                metrics={obModule}
                status={ob.status}
                onRetry={ob.retry}
                isRetrying={ob.isRetrying}
              />
            )}
            {canViewCorteManga && (
              <ServiceOrderModuleCard
                section="ocm"
                href="/manufacturing/corte-manga"
                icon={SliceIcon}
                iconBg="bg-amber-50 dark:bg-amber-500/10"
                iconText="text-amber-500"
                title="Órdenes de Corte de Manga"
              />
            )}
            {canViewReflective && (
              <ServiceOrderModuleCard
                section="or"
                href="/manufacturing/reflective-orders"
                icon={RulerIcon}
                iconBg="bg-emerald-50 dark:bg-emerald-500/10"
                iconText="text-emerald-500"
                title="Órdenes de Reflejante"
              />
            )}
          </div>
          {/* Distribución por estatus bajo los módulos (antes en una fila aparte):
              así la columna ancha no deja un hueco junto al panel derecho. */}
          {op && (
            <div className="rounded-xl bg-white dark:bg-black border border-slate-200 dark:border-white/10 p-5 shadow-sm">
              <div className="mb-4">
                <h2 className="text-sm font-bold text-slate-800 dark:text-white">Distribución por estatus</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Órdenes de Producción — {fmt(opMetrics?.all ?? 0, opUnavailable)}{" "}
                  {plural(opMetrics?.all ?? 0, "total", "totales")}
                </p>
              </div>
              <div className="space-y-2.5">
                {opMetrics?.byStatus.map((item) => {
                  const status = productionOrderStatusEntry(item.estatus, item.display);
                  return (
                    <DistBar
                      key={item.estatus}
                      label={status.label}
                      count={item.count}
                      total={opMetrics.all}
                      dotCls={status.dot}
                      labelCls={status.cls}
                    />
                  );
                })}
              </div>
            </div>
          )}
          {/* Totales consolidados, en su propia tarjeta con o sin OP. */}
          <div className="rounded-xl bg-white dark:bg-black border border-slate-200 dark:border-white/10 p-5 shadow-sm">
            {totals}
          </div>
        </div>

        {/* Panel derecho (1/3): alertas + recientes (OP) */}
        {op && (
          <div className="space-y-4">
            <StoppedOrdersPanel />
            <RecentOrdersPanel />
          </div>
        )}
      </div>

    </div>
  );
}
