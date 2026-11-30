"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { PACKINGS_KEY, packingsTable } from "../constants/packingsTable";
import type { PackingListItem } from "../interfaces/packing.interface";
import { getPackingsKpis, getPackingsPage } from "../services/actions";

// A nivel de módulo: una referencia estable entre renders.
const packingsAdapter = limitOffsetAdapter<PackingListItem>();

/**
 * Embarques en MODO SERVIDOR: búsqueda, orden y página en la URL; la página que
 * lo monta lo envuelve en `<Suspense>`. Consulta bajo
 * `["packings", "list", params]`, así que invalidar `["packings"]` refresca la
 * lista y los KPIs.
 */
export const usePackingsTable = () =>
  useServerTable({
    definition: packingsTable,
    queryKey: PACKINGS_KEY,
    queryFn: getPackingsPage,
    adapter: packingsAdapter,
    toastId: "packings-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar los embarques. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los embarques.",
  });

/** KPIs globales: no dependen de la búsqueda ni de la página. */
export const usePackingsKpis = () =>
  useGuardedQuery(
    { queryKey: [...PACKINGS_KEY, "kpis"], queryFn: getPackingsKpis },
    { toastId: "packings-kpis-refetch-error" },
  );
