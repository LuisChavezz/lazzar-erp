"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { LOCATIONS_KEY, locationsAdapter, locationsTable } from "../constants/locationsTable";
import { getLocationsFiltros, getLocationsPage } from "../services/actions";

/**
 * Ubicaciones en MODO SERVIDOR: filtros, búsqueda, orden y página en la URL
 * (prefijo `ubi_`); `ConfigDetailView` la envuelve en `<Suspense>`. Consulta
 * bajo `["locations", "list", params]`.
 */
export const useLocationsTable = () =>
  useServerTable({
    definition: locationsTable,
    queryKey: LOCATIONS_KEY,
    queryFn: getLocationsPage,
    adapter: locationsAdapter,
    toastId: "locations-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar las ubicaciones. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las ubicaciones.",
  });

/** Almacenes, estatus y tipos con ubicaciones (sin filtros), para los filtros de la tabla. */
export const useLocationsFiltros = () =>
  useGuardedQuery(
    { queryKey: [...LOCATIONS_KEY, "filtros"], queryFn: getLocationsFiltros },
    { toastId: "locations-filtros-refetch-error" },
  );
