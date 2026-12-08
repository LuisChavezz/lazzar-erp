"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable, type ServerTableRequest } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  SCHEDULED_PARCIALIDADES_QUERY_KEY,
  scheduledParcialidadesOptionsQueryKey,
} from "@/src/features/orders/constants/ordersQueryKeys";
import { withoutAmountCriteria } from "@/src/features/orders/utils/pedidoListParams";
import {
  getScheduledParcialidadesFilterOptions,
  getScheduledParcialidadesPage,
} from "../services/actions";
import type {
  ScheduledParcialidad,
  ScheduledParcialidadesPage,
} from "../interfaces/scheduled-parcialidad.interface";
import {
  scheduledParcialidadesTable,
  toScheduledParcialidadesApiParams,
} from "../utils/scheduledParcialidadesParams";

// A nivel de módulo: una referencia estable entre renders.
const scheduledParcialidadesAdapter = limitOffsetAdapter<
  ScheduledParcialidad,
  ScheduledParcialidadesPage
>();

// Los `rango_*` de la URL se traducen aquí, así que nunca llega al endpoint
// una clave que no está en su lista blanca (responde 400).
const fetchScheduledParcialidadesPage = (params: ServerTableRequest) =>
  getScheduledParcialidadesPage(toScheduledParcialidadesApiParams(params));

/**
 * "Pedidos programados" en MODO SERVIDOR (`parcialidades/`): filtros,
 * búsqueda, orden y página viven en la URL (`useServerTable`), así que la
 * página que lo monta lo envuelve en `<Suspense>`.
 *
 * `puedeVerImportes`: el `puede_ver_importes` de `opciones/`. Con `false` el
 * rango y el orden por importe de la URL se tratan como ausentes
 * (`withoutAmountCriteria`); `undefined` (aún no se sabe, o falló) deja la
 * definición completa: el backend los acepta y los ignora a quien no los ve.
 */
export const useScheduledOrdersTable = (puedeVerImportes: boolean | undefined) =>
  useServerTable({
    definition:
      puedeVerImportes === false
        ? withoutAmountCriteria(scheduledParcialidadesTable)
        : scheduledParcialidadesTable,
    queryKey: SCHEDULED_PARCIALIDADES_QUERY_KEY,
    queryFn: fetchScheduledParcialidadesPage,
    adapter: scheduledParcialidadesAdapter,
    toastId: "scheduled-parcialidades-table-refetch-error",
    refetchErrorMessage:
      "No se pudieron actualizar los pedidos programados. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los pedidos programados.",
    // La vista por defecto se conserva 30 min en caché, como la lista anterior.
    cacheDefaultView: true,
  });

/**
 * Catálogos de los filtros de encabezado (`parcialidades/opciones/`) de todo el
 * conjunto visible, y `puede_ver_importes`. Los consumen el panel y los
 * encabezados con filtro (no la factoría de columnas): la tabla solo tiene una
 * página. Misma llave en todos, así que es una sola petición.
 */
export const useScheduledOrderFilterOptions = () =>
  useGuardedQuery(
    {
      queryKey: scheduledParcialidadesOptionsQueryKey,
      // Envuelta: pelada, React Query le pasaría su contexto como argumento.
      queryFn: () => getScheduledParcialidadesFilterOptions(),
    },
    {
      toastId: "scheduled-parcialidades-options-refetch-error",
      errorMessage: "No se pudieron actualizar las opciones de los filtros.",
    },
  );
