"use client";

import { keepPreviousData, type QueryKey } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable, type ServerTableRequest } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  readServerTableState,
  toServerTableCriteria,
  type ServerTableDefinition,
  type ServerTableFilterParams,
} from "@/src/utils/serverTableParams";
import {
  exportOrders,
  getOrdersPage,
  getPedidoFilterOptions,
  getPedidoKpisMesa,
} from "../services/actions";
import {
  PEDIDO_AMOUNTS_VISIBILITY_CACHE_OPTIONS,
  pedidoAmountsVisibilityQueryKey,
  pedidoFilterOptionsQueryKey,
  pedidoKpisMesaQueryKey,
} from "../constants/ordersQueryKeys";
import type { PedidoListItem } from "../interfaces/order.interface";
import type { PedidoExportRow } from "../interfaces/pedido-list.interface";
import {
  toPedidoKpisApiParams,
  toPedidoListApiParams,
  amountsVisible,
  CURRENCY_FILTER_KEY,
  currencyGatedTable,
  definitionForAmounts,
  dropAmountsWithoutCurrency,
  type PedidoVirtualFilterValues,
} from "../utils/pedidoListParams";

// A nivel de módulo: una referencia estable entre renders.
const pedidosAdapter = limitOffsetAdapter<PedidoListItem>();

const MIS_PEDIDOS_PARAM = { mis_pedidos: "true" } as const;

interface UsePedidosTableOptions<P extends ServerTableFilterParams> {
  definition: ServerTableDefinition<P>;
  /** Prefijo de la llave (bajo `["orders"]`, para que las mutaciones lo invaliden). */
  queryKey: QueryKey;
  /** `?mis_pedidos=true`: solo los pedidos de cotizaciones del usuario. */
  misPedidos?: boolean;
  toastId: string;
  /** Conserva 30 min la vista por defecto (ver `useServerTable`). */
  cacheDefaultView?: boolean;
  /**
   * `puede_ver_importes` del usuario, de una consulta que la pantalla ya carga.
   * Solo con `true` se envían los rangos y el orden por importe de la URL; con
   * `false` o `undefined` (aún no se sabe, o falló) se tratan como ausentes
   * (`definitionForAmounts`). El hook devuelve `showAmounts`, la MISMA
   * decisión, para que la pantalla monte la columna de importe con ella.
   */
  puedeVerImportes?: boolean;
  /**
   * `true`: el rango y el orden por importe exigen una moneda elegida
   * (`currencyGatedTable`, EC-1145); la definición debe tener el filtro
   * `moneda`. Por defecto `false`: Mis pedidos no la exige.
   */
  requireCurrency?: boolean;
  /**
   * Valores virtuales de los filtros de ESTA lista (`toPedidoListApiParams`),
   * p. ej. `SALES_VIRTUAL_FILTER_VALUES` en Mis pedidos. Sin ellos, ninguno.
   */
  virtualFilterValues?: PedidoVirtualFilterValues;
}

/**
 * Una lista de pedidos en MODO SERVIDOR (`GET /ventas/pedidos/`): filtros,
 * búsqueda, orden y página viven en la URL (`useServerTable`), así que la
 * página que la monta la envuelve en `<Suspense>`.
 *
 * Además de lo de `useServerTable` devuelve `fetchExportRows`: TODO el conjunto
 * de los criterios vigentes desde `exportar/` (una sola petición, sin paginar),
 * leídos de la URL al llamarla.
 */
export const usePedidosTable = <P extends ServerTableFilterParams>({
  definition: fullDefinition,
  queryKey,
  misPedidos = false,
  toastId,
  cacheDefaultView,
  puedeVerImportes,
  requireCurrency = false,
  virtualFilterValues,
}: UsePedidosTableOptions<P>) => {
  const scope = misPedidos ? MIS_PEDIDOS_PARAM : undefined;
  const moneda = useSearchParams().get(CURRENCY_FILTER_KEY);
  const { definition, canonicalUrl } = requireCurrency
    ? currencyGatedTable(fullDefinition, puedeVerImportes, moneda)
    : {
        definition: definitionForAmounts(fullDefinition, puedeVerImportes),
        canonicalUrl: undefined,
      };
  const toApiParams = <T extends string | number>(params: Readonly<Record<string, T>>) =>
    toPedidoListApiParams(
      requireCurrency ? dropAmountsWithoutCurrency(params) : params,
      virtualFilterValues,
    );
  const table = useServerTable({
    definition,
    queryKey,
    // Los `rango_*` de la URL se traducen aquí, así que también los traduce la
    // exportación por páginas (`fetchAllRows` pasa por esta misma función).
    queryFn: (params: ServerTableRequest) =>
      getOrdersPage({ ...toApiParams(params), ...scope }),
    adapter: pedidosAdapter,
    toastId,
    refetchErrorMessage: "No se pudieron actualizar los pedidos. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los pedidos.",
    cacheDefaultView,
    canonicalUrl,
  });

  /**
   * Filas de `exportar/` con los criterios de la URL AL LLAMARLA (como
   * `fetchAllRows`): un clic justo después de cambiar un filtro exporta lo
   * nuevo. `table.criteria` es el de este render, así que se lee de la URL.
   */
  const fetchExportRows = (): Promise<PedidoExportRow[]> => {
    const currentQuery = new URLSearchParams(window.location.search);
    const current = readServerTableState(definition, (key) => currentQuery.get(key));
    return exportOrders({
      ...toApiParams(toServerTableCriteria(definition, current)),
      ...scope,
    });
  };

  return {
    ...table,
    fetchExportRows,
    /**
     * ¿Se monta la columna (y su filtro y su orden) de importe? La misma regla
     * que decide si se envían los criterios de importe (`amountsVisible`).
     */
    showAmounts: amountsVisible(puedeVerImportes),
  };
};

/**
 * Indicadores de Mesa de Control (`kpis-mesa/`) del MISMO conjunto que la
 * tabla: recibe sus `criteria` (filtros y búsqueda; el orden se descarta).
 * Mientras llegan los de criterios nuevos se conservan los anteriores
 * (`keepPreviousData`), igual que las filas de la tabla.
 */
export const usePedidoKpisMesa = (criteria: Readonly<Record<string, string>>) => {
  const params = toPedidoKpisApiParams(criteria);
  return useGuardedQuery(
    {
      queryKey: pedidoKpisMesaQueryKey(params),
      queryFn: () => getPedidoKpisMesa(params),
      placeholderData: keepPreviousData,
    },
    {
      toastId: "pedido-kpis-mesa-refetch-error",
      errorMessage: "No se pudieron actualizar los indicadores. Se muestran los datos anteriores.",
    },
  );
};

/**
 * ¿El usuario ve importes de pedidos? SOLO para Compras › Pedidos, la única
 * lista sin una consulta propia que traiga `puede_ver_importes` (Mesa lo toma
 * de su `kpis-mesa/` filtrado y Mis pedidos de su `kpis/`): pide `kpis-mesa/`
 * sin filtros (la regla es por usuario, EC-784). Devuelve la respuesta del
 * backend tal cual: `undefined` hasta que llega o si falla.
 *
 * Llave por usuario (`pedidoAmountsVisibilityQueryKey`, deshabilitada hasta
 * que la sesión trae su id), fuera del prefijo `["orders"]` (las mutaciones de
 * pedidos no la invalidan). `staleTime` infinito
 * (`PEDIDO_AMOUNTS_VISIBILITY_CACHE_OPTIONS`): el permiso no cambia en la
 * sesión, así que una respuesta no se vuelve a pedir; si cambia el rol, se
 * refleja al recargar la página. Un fallo NO se guarda para la sesión: se
 * reintenta (`retry` del `QueryClient`) y, sin respuesta, se vuelve a pedir al
 * montar la pantalla otra vez (`retryOnMount`). Mientras no hay respuesta, la
 * lista no monta la columna de importe ni envía sus criterios
 * (`amountsVisible`).
 *
 * TODO(nucleo-erp#978): quitar esta petición cuando `opciones/`, que la
 * pantalla ya carga, traiga `puede_ver_importes`.
 */
export const usePedidoAmountsVisibility = (): boolean | undefined => {
  const userId = useSession().data?.user?.id;
  const { data } = useGuardedQuery(
    {
      queryKey: pedidoAmountsVisibilityQueryKey(userId ?? ""),
      enabled: Boolean(userId),
      queryFn: async () => (await getPedidoKpisMesa({})).puede_ver_importes,
      ...PEDIDO_AMOUNTS_VISIBILITY_CACHE_OPTIONS,
    },
    // Sin toast propio: un fallo solo deja la decisión sin respuesta.
    { toastId: "pedido-amounts-visibility", silent: true },
  );
  return data;
};

/**
 * Catálogos de los filtros de encabezado (`opciones/`) de todo el conjunto
 * visible. Los consumen los encabezados con filtro (no la factoría de
 * columnas): la tabla solo tiene una página.
 */
export const usePedidoFilterOptions = (misPedidos = false) =>
  useGuardedQuery(
    {
      queryKey: pedidoFilterOptionsQueryKey(misPedidos),
      queryFn: () => getPedidoFilterOptions(misPedidos ? MIS_PEDIDOS_PARAM : {}),
    },
    {
      toastId: misPedidos ? "pedido-filter-options-mis-refetch-error" : "pedido-filter-options-refetch-error",
      errorMessage: "No se pudieron actualizar las opciones de los filtros.",
    },
  );
