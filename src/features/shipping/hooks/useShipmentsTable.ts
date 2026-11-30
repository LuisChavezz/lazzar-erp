"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { SHIPMENTS_KEY } from "../constants/shipmentQueryKeys";
import { shipmentsTable } from "../constants/shipmentsTable";
import type { ShipmentListItem } from "../interfaces/shipping.interface";
import { getShipmentsFiltros, getShipmentsPage } from "../services/actions";

// A nivel de módulo: una referencia estable entre renders.
const shipmentsAdapter = limitOffsetAdapter<ShipmentListItem>();

/**
 * Envíos en MODO SERVIDOR: filtros, búsqueda, orden y página en la URL; la
 * página que lo monta lo envuelve en `<Suspense>`. Consulta bajo
 * `["shipments", "list", params]`, así que invalidar `["shipments"]` refresca la
 * lista y las opciones de los filtros.
 */
export const useShipmentsTable = () =>
  useServerTable({
    definition: shipmentsTable,
    queryKey: SHIPMENTS_KEY,
    queryFn: getShipmentsPage,
    adapter: shipmentsAdapter,
    toastId: "shipments-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar los envíos. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los envíos.",
  });

/**
 * Meses, clientes y transportes con envíos, para los filtros de encabezado.
 * Siempre los de TODOS los estados: si siguieran el estado elegido, una opción
 * ya aplicada podría desaparecer del menú con su filtro aún activo.
 */
export const useShipmentsFiltros = () =>
  useGuardedQuery(
    { queryKey: [...SHIPMENTS_KEY, "filtros"], queryFn: getShipmentsFiltros },
    { toastId: "shipments-filtros-refetch-error" },
  );
