/**
 * ReceiptOrderSelector.tsx
 *
 * Paso 1 del flujo de recepción — "Seleccionar Orden".
 *
 * Decisión de diseño: el tipo de orden (Compra vs Producción) se elige con un
 * toggle DENTRO de este mismo paso, NO como un paso adicional del wizard. Así
 * "PASO 1 DE 2" y el `StepProgressBar` no cambian. Las dos listas NUNCA se
 * mezclan: el toggle decide cuál (`ordenes_compra` u `ordenes_produccion`) se
 * muestra. Compra es el valor por defecto (preserva el comportamiento previo).
 * Al cambiar de tipo se limpia la selección, ya que pertenece a la otra lista.
 *
 * La búsqueda corre EN EL SERVIDOR (EC-987): un solo `q` filtra a la vez las OC
 * (folio, referencia, proveedor) y las OP (folio, pedido, SKU o nombre del
 * renglón). El texto lo guarda quien monta la lista (el wizard), porque el
 * paso 2 usa la misma consulta. Cada lista trae como mucho 50 órdenes; si el
 * backend cortó (`*_truncado`) se avisa para que el usuario acote buscando.
 * La orden elegida sigue fija arriba aunque la búsqueda ya no la traiga.
 *
 * La pestaña Producción lista también las SM pendientes de recibir (EC-912):
 * ver `utils/receiptCandidates.ts`. Las SM no se filtran en el servidor: el
 * mismo término las filtra en memoria.
 */

"use client";

import { useMemo } from "react";
import {
  useReceiptOnboardingData,
  type ReceiptOnboardingQueryData,
} from "../hooks/useReceiptOnboardingData";
import { isInitialReceiptOnboardingParams } from "../utils/receiptOnboardingParams";
import { onboardingLoadErrorMessage } from "@/src/features/purchase-orders/utils/onboardingLoadError";
import { ServerSearchSelectList } from "@/src/components/ServerSearchSelectList";
import { SegmentedControl } from "@/src/components/SegmentedControl";
import { Loader } from "@/src/components/Loader";
import { renderRadioIndicator } from "@/src/components/RadioIndicator";
import { formatLocalDate } from "@/src/utils/formatDate";
import {
  TIPO_COMPRA_OPTIONS,
  tipoCompraLabel,
  type TipoCompra,
} from "@/src/features/purchase-orders/constants/purchaseOrderTipoCompra";
import type {
  ReceiptOnboardingPurchaseOrder,
  ReceiptOrderCandidate,
  ReceiptOrderType,
  ReceiptOnboardingParams,
} from "../interfaces/receipt-onboarding.interface";
import {
  buildProductionTabRows,
  productionTabRowCandidate,
  productionTabRowDisabledReason,
  productionTabRowKey,
  productionTabRowMatches,
  selectedProductionRow,
  salidaMaquilaOrigenNombre,
  salidaMaquilaPendienteTexto,
  type ProductionTabRow,
} from "../utils/receiptCandidates";

interface ReceiptOrderSelectorProps {
  orderType: ReceiptOrderType;
  onOrderTypeChange: (type: ReceiptOrderType) => void;
  /** La orden elegida (fija arriba aunque la búsqueda no la traiga), o `null`. */
  selected: ReceiptOrderCandidate | null;
  /**
   * `requestParams`: los filtros de la consulta de la que salió la fila (con
   * `keepPreviousData` pueden no ser los del buscador). El paso 2 vuelve a leer
   * esa misma consulta.
   */
  onSelect: (
    candidate: ReceiptOrderCandidate | null,
    requestParams: ReceiptOnboardingParams | null,
  ) => void;
  /** Tipo de compra que viaja como `?tipo_compra=` (`null` = ambos). */
  purchaseType: TipoCompra | null;
  onPurchaseTypeChange: (value: TipoCompra | null) => void;
  /** Texto del buscador TAL CUAL se teclea. */
  search: string;
  onSearchChange: (value: string) => void;
  /** El usuario sigue tecleando: el término de la consulta aún no alcanza al texto. */
  isDebouncing: boolean;
}

/** Estado de la consulta de onboarding que alimenta la lista. */
export interface ReceiptOrderSelectorSource {
  onboardingData: ReceiptOnboardingQueryData | undefined;
  /** Los filtros de la consulta actual (los del buscador, ya debounced). */
  params: ReceiptOnboardingParams;
  isLoading: boolean;
  isInitialError: boolean;
  error: unknown;
  /** Lo pintado es de la búsqueda anterior: la nueva sigue en camino. */
  isPlaceholderData: boolean;
  refetch: () => unknown;
}

interface ReceiptOrderSelectorViewProps extends ReceiptOrderSelectorProps {
  source: ReceiptOrderSelectorSource;
  /**
   * Lista también las SM por recibir en la pestaña Producción (EC-912). El
   * encuadre RFID (EC-961) las oculta: se levanta solo sobre una OC u OP.
   */
  includeSalidasMaquila?: boolean;
}

/** Tope de OC y de OP por respuesta (`TOPE_ORDENES_ONBOARDING` del backend, EC-987). */
const ORDERS_CAP = 50;

/** Altura fija de la lista: llena el diálogo sin hueco y no salta al filtrar. */
const LIST_HEIGHT = "h-72";

const ORDER_TYPE_OPTIONS: { value: ReceiptOrderType; label: string }[] = [
  { value: "compra", label: "Orden de Compra" },
  { value: "produccion", label: "Orden de Producción" },
];

// Filtro de tipo de compra de la pestaña Compra: "todos" o un `TipoCompra`.
// Viaja como `?tipo_compra=` (EC-996): el backend acota las OC antes de su tope
// de 50, así que filtrar en memoria escondería OC del tipo elegido.
type PurchaseTypeFilter = TipoCompra | "todos";

const PURCHASE_TYPE_FILTER_OPTIONS: { value: PurchaseTypeFilter; label: string }[] = [
  { value: "todos", label: "Todos" },
  ...TIPO_COMPRA_OPTIONS,
];

/** Paso 1 de "Nueva Recepción", alimentado por `recepciones/onboarding/?q=`. */
export function ReceiptOrderSelector({
  params,
  ...props
}: ReceiptOrderSelectorProps & {
  /** Filtros de la consulta (`q` ya debounced y el tipo de compra). */
  params: ReceiptOnboardingParams;
}) {
  return <ReceiptOrderSelectorView {...props} source={useReceiptOnboardingData(params)} />;
}

/**
 * La lista de órdenes sin su consulta: la recibe en `source`. La reutiliza el
 * alta del encuadre RFID (EC-961) con `recepcion-rfid-encuadres/onboarding/`,
 * que responde la misma forma.
 */
export function ReceiptOrderSelectorView({
  orderType,
  onOrderTypeChange,
  selected,
  onSelect,
  purchaseType,
  onPurchaseTypeChange,
  search,
  onSearchChange,
  isDebouncing,
  source,
  includeSalidasMaquila = true,
}: ReceiptOrderSelectorViewProps) {
  const { onboardingData, isLoading, isInitialError: isError, error, isPlaceholderData } = source;
  const busqueda = onboardingData?.busqueda;
  const term = search.trim().toLowerCase();

  // Stabilise references so downstream reads don't recalculate every render
  const purchaseOrders = useMemo(() => busqueda?.ordenes_compra ?? [], [busqueda?.ordenes_compra]);
  // OPs y SMs pendientes en una sola lista (EC-912). Cada fila con llave
  // propia (`op-`/`sm-`): la OP 12 y la SM 12 son filas distintas. Las OP ya
  // vienen filtradas por el servidor; las SM no aceptan `q`, así que el mismo
  // término las filtra aquí.
  const productionRows = useMemo(
    () =>
      buildProductionTabRows(
        busqueda?.ordenes_produccion ?? [],
        includeSalidasMaquila ? (busqueda?.salidas_maquila ?? []) : [],
      ).filter((row) => row.kind === "op" || term === "" || productionTabRowMatches(row, term)),
    [busqueda?.ordenes_produccion, busqueda?.salidas_maquila, includeSalidasMaquila, term],
  );

  // La fila elegida sale de la consulta pintada (con `keepPreviousData`, la
  // anterior mientras llega la nueva).
  const select = (candidate: ReceiptOrderCandidate | null) =>
    onSelect(candidate, candidate ? (onboardingData?.requestParams ?? source.params) : null);

  const isCompra = orderType === "compra";
  const isSearching = isPlaceholderData || isDebouncing;
  const pinnedPurchaseOrders = selected?.type === "compra" ? [selected.order] : [];
  const pinnedProductionRow = selectedProductionRow(selected);

  const handleTypeChange = (next: ReceiptOrderType) => {
    if (next === orderType) return;
    select(null); // La selección pertenece a la otra lista — limpiar
    onOrderTypeChange(next);
  };

  // ── Loading state (single query loads both lists) ─────────────────────────
  if (isLoading) {
    return (
      <Loader
        title="Cargando órdenes"
        message="Obteniendo lista de órdenes..."
      />
    );
  }

  // ── Error state ───────────────────────────────────────────────────────────
  // Solo la PRIMERA carga (sin texto ni tipo) ocupa el paso entero. Una
  // búsqueda o un filtro que falla se muestra dentro de la lista, con el
  // buscador y "Reintentar" a la mano para corregirlo.
  if (isError && isInitialReceiptOnboardingParams(source.params)) {
    return (
      <div className="p-4">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          Error al cargar las órdenes
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          {onboardingLoadErrorMessage(error)}
        </p>
      </div>
    );
  }

  // ── Estado vacío total: sin búsqueda, ningún tipo de orden tiene resultados ──
  if (
    !isError &&
    isInitialReceiptOnboardingParams(source.params) &&
    !isSearching &&
    purchaseOrders.length === 0 &&
    productionRows.length === 0
  ) {
    return (
      <p className="text-sm text-slate-400 text-center py-6">
        No hay órdenes disponibles para recepcionar.
      </p>
    );
  }

  // Lo que se lista viene recortado por el backend: se dice cuántas y cómo
  // llegar a las demás (la búsqueda va al servidor). Las SM no se buscan en el
  // servidor, así que su aviso no lo promete.
  const truncatedNotices = isCompra
    ? busqueda?.ordenes_compra_truncado
      ? [`Se muestran las ${ORDERS_CAP} órdenes de compra más recientes. Busca por folio, referencia o proveedor para encontrar otras.`]
      : []
    : [
        ...(busqueda?.ordenes_produccion_truncado
          ? [`Se muestran las ${ORDERS_CAP} órdenes de producción más recientes. Busca por folio, pedido o SKU para encontrar otras.`]
          : []),
        ...(includeSalidasMaquila && busqueda?.salidas_maquila_truncado
          ? [`Se muestran las primeras ${busqueda.salidas_maquila?.length ?? 0} salidas a maquila por recibir.`]
          : []),
      ];

  // Comunes a las dos listas: la búsqueda es UNA sola para OC y OP.
  const listProps = {
    search,
    onSearchChange,
    hasResults: onboardingData !== undefined,
    isInitialError: isError,
    isSearching,
    onRetry: () => void source.refetch(),
    errorMessage: `No se pudieron cargar las órdenes. ${onboardingLoadErrorMessage(error)}`,
    maxHeightClassName: LIST_HEIGHT,
    renderIndicator: renderRadioIndicator,
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Order-type toggle — las dos listas NO se mezclan */}
      <SegmentedControl
        options={ORDER_TYPE_OPTIONS}
        value={orderType}
        onChange={handleTypeChange}
        className="self-start"
      />

      {/* Altura mínima fija del área de la lista: así filtrar por tipo o
          cambiar Compra/Producción no encoge el diálogo, que al estar
          centrado se recolocaría y movería los controles bajo el cursor. */}
      <div className="flex flex-col gap-3">
        {isCompra && (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Tipo de compra
            </span>
            {/* En pantalla angosta ocupa todo el ancho y reparte el espacio
                entre las tres opciones (con menos padding) para no desbordar
                el diálogo; desde `sm` recupera el aspecto del toggle. La orden
                elegida sigue fija arriba aunque el filtro la oculte. */}
            <SegmentedControl
              options={PURCHASE_TYPE_FILTER_OPTIONS}
              value={purchaseType ?? "todos"}
              onChange={(next) => onPurchaseTypeChange(next === "todos" ? null : next)}
              className="w-full sm:w-auto [&>button]:flex-1 [&>button]:px-2 sm:[&>button]:flex-none sm:[&>button]:px-5"
            />
          </div>
        )}

        {truncatedNotices.map((notice) => (
          <p key={notice} role="status" className="text-[11px] text-slate-500 dark:text-slate-400 px-1">
            {notice}
          </p>
        ))}

        {isCompra ? (
          <ServerSearchSelectList<ReceiptOnboardingPurchaseOrder>
            key="compra"
            {...listProps}
            searchPlaceholder="Buscar por folio, referencia o proveedor..."
            results={purchaseOrders}
            pinned={pinnedPurchaseOrders}
            total={purchaseOrders.length}
            getKey={(order) => order.id}
            isSelected={(order) => selected?.type === "compra" && selected.order.id === order.id}
            onSelect={(order) =>
              select(
                selected?.type === "compra" && selected.order.id === order.id
                  ? null
                  : { type: "compra", order },
              )
            }
            emptyMessage={
              purchaseType === null
                ? "No hay órdenes de compra disponibles."
                : "No hay órdenes de compra de este tipo."
            }
            noResultsMessage="No se encontraron órdenes de compra"
            renderContent={(order) => (
              <>
                <p className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {order.folio ?? "Sin folio"}
                </p>
                {/* `flex-wrap` y no `shrink-0` en el tipo: así, en pantalla
                    angosta, el tipo baja de renglón en vez de imponer su
                    ancho completo a la fila (y ensanchar el diálogo). */}
                <p className="flex flex-wrap min-w-0 gap-x-1 text-xs text-slate-500 dark:text-slate-400">
                  <span className={`truncate max-w-full ${order.proveedor_nombre ? "" : "italic text-slate-400"}`}>
                    {order.proveedor_nombre || "Sin proveedor"}
                  </span>
                  <span className="whitespace-nowrap">· {tipoCompraLabel(order.tipo_compra)}</span>
                </p>
              </>
            )}
          />
        ) : (
          <ServerSearchSelectList<ProductionTabRow>
            key="produccion"
            {...listProps}
            searchPlaceholder={
              includeSalidasMaquila
                ? "Buscar OP por folio, pedido o SKU, o SM por folio, maquilero o bordador..."
                : "Buscar por folio, pedido o SKU..."
            }
            results={productionRows}
            pinned={pinnedProductionRow ? [pinnedProductionRow] : []}
            total={productionRows.length}
            getKey={productionTabRowKey}
            isSelected={(row) =>
              pinnedProductionRow !== null && productionTabRowKey(row) === productionTabRowKey(pinnedProductionRow)
            }
            getItemDisabledReason={productionTabRowDisabledReason}
            onSelect={(row) =>
              select(
                pinnedProductionRow !== null && productionTabRowKey(row) === productionTabRowKey(pinnedProductionRow)
                  ? null
                  : productionTabRowCandidate(row),
              )
            }
            emptyMessage={
              includeSalidasMaquila
                ? "No hay órdenes de producción ni salidas a maquila por recibir."
                : "No hay órdenes de producción por recibir."
            }
            noResultsMessage="No se encontraron órdenes de producción"
            renderContent={(row) =>
              row.kind === "op" ? (
                <>
                  <p className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {row.order.folio}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {row.order.pedido_id !== null
                      ? `Pedido #${row.order.pedido_id}`
                      : `Inicio: ${formatLocalDate(row.order.fecha_inicio)}`}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {row.salidaMaquila.origen_folio}
                  </p>
                  {/* Sin el `total` de la SM: recibir no es ver costos. */}
                  <p className="flex flex-wrap min-w-0 gap-x-1 text-xs text-slate-500 dark:text-slate-400">
                    <span className="whitespace-nowrap">
                      {row.salidaMaquila.folio} · {salidaMaquilaOrigenNombre(row.salidaMaquila)}
                    </span>
                    <span className="truncate max-w-full">
                      · {row.salidaMaquila.centro_confeccion_nombre}
                    </span>
                  </p>
                  {salidaMaquilaPendienteTexto(row.salidaMaquila) && (
                    <p className="text-xs font-medium tabular-nums text-amber-700 dark:text-amber-300">
                      {salidaMaquilaPendienteTexto(row.salidaMaquila)}
                    </p>
                  )}
                </>
              )
            }
          />
        )}
      </div>
    </div>
  );
}
