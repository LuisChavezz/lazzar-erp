import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  getSpecialOrderClientes,
  getSpecialOrdersPage,
  getSpecialOrdersSummary,
} from "../services/actions";
import {
  SPECIAL_ORDERS_KEY,
  specialOrderClientesParams,
  specialOrderListRequest,
  specialOrdersTable,
  specialOrdersTableKey,
  type SpecialOrderTab,
} from "../constants/specialOrdersTable";
import type { SpecialOrderListItem } from "../interfaces/special-order.interface";

/**
 * DESVIACIÓN DELIBERADA de los defaults del QueryClient (15 min de
 * `staleTime`, sin refetch al enfocar): lo que alimenta los pedidos especiales
 * cambia en OTRA sesión —Mesa de Control autoriza cotizaciones y edita
 * clasificación/fecha desde su navegador—, así que ninguna invalidación local
 * lo alcanzaría. Con `staleTime: 0` la consulta se refresca al montar y, con
 * `refetchOnWindowFocus`, al volver a la pestaña. Lo usan el detalle y los
 * conteos; la tabla se relee al montar (`refetchOnMount: "always"`).
 */
export const SPECIAL_ORDERS_FRESHNESS = {
  staleTime: 0,
  refetchOnWindowFocus: true,
} as const;

// A nivel de módulo: una referencia estable entre renders.
const specialOrdersAdapter = limitOffsetAdapter<SpecialOrderListItem>();

/**
 * Pedidos especiales en MODO SERVIDOR (EC-1047): filtros, búsqueda, orden y
 * página en la URL; la pestaña decide `completo`. Llave bajo
 * `["special-orders"]`, que las acciones ya invalidan.
 */
export const useSpecialOrdersTable = (tab: SpecialOrderTab) =>
  useServerTable({
    definition: specialOrdersTable,
    queryKey: specialOrdersTableKey(tab),
    queryFn: (params) => getSpecialOrdersPage(specialOrderListRequest(tab, params)),
    adapter: specialOrdersAdapter,
    toastId: "special-orders-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar los pedidos especiales. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los pedidos especiales.",
    refetchOnMount: "always",
    // Como sus conteos: al volver a la pestaña, tabla y conteos se releen juntos.
    refetchOnWindowFocus: true,
  });

/** Conteos de las pestañas y atrasados (`resumen/`) con los criterios de la tabla. */
export const useSpecialOrdersSummary = (params: Readonly<Record<string, string>>) =>
  useGuardedQuery(
    {
      queryKey: [...SPECIAL_ORDERS_KEY, "resumen", params],
      queryFn: () => getSpecialOrdersSummary(params),
      placeholderData: keepPreviousData,
      ...SPECIAL_ORDERS_FRESHNESS,
    },
    { toastId: "special-orders-resumen-refetch-error" },
  );

/**
 * Clientes del filtro de encabezado (`clientes/`): faceta con los filtros de la
 * tabla salvo el propio cliente, buscada por nombre. Solo con el menú abierto
 * (`enabled`).
 */
export const useSpecialOrderClientes = (
  tab: SpecialOrderTab,
  criteria: Readonly<Record<string, string>>,
  query: string,
  enabled: boolean,
) => {
  const params = specialOrderClientesParams(tab, criteria, query);
  return useGuardedQuery(
    {
      queryKey: [...SPECIAL_ORDERS_KEY, "clientes", params],
      queryFn: () => getSpecialOrderClientes(params),
      placeholderData: keepPreviousData,
      enabled,
    },
    { toastId: "special-orders-clientes-refetch-error" },
  );
};
