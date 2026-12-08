import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  SALIDAS_MAQUILA_KEY,
  type SALIDAS_MAQUILA_TABLE,
  salidaMaquilaListRequest,
  salidasMaquilaTableKey,
  type SalidaMaquilaTab,
} from "../constants/salidasMaquilaTable";
import type { SalidaMaquilaListItem } from "../interfaces/salida-maquila.interface";
import { getSalidasMaquilaPage, getSalidasMaquilaSummary } from "../services/actions";

// A nivel de módulo: una referencia estable entre renders.
const salidasAdapter = limitOffsetAdapter<SalidaMaquilaListItem>();

/**
 * Salidas a maquila en MODO SERVIDOR (EC-1047). `definition` es la de con o sin
 * `total` según el permiso de costos (`SALIDAS_MAQUILA_TABLE[_WITH_TOTAL]`); la
 * pestaña decide el `estatus`.
 */
export const useSalidasMaquilaTable = (
  tab: SalidaMaquilaTab,
  definition: typeof SALIDAS_MAQUILA_TABLE,
) =>
  useServerTable({
    definition,
    queryKey: salidasMaquilaTableKey(tab),
    queryFn: (params) => getSalidasMaquilaPage(salidaMaquilaListRequest(tab, params)),
    adapter: salidasAdapter,
    toastId: "salidas-maquila-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar las salidas a maquila. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las salidas a maquila.",
    refetchOnMount: "always",
  });

/** Conteos de las pestañas (`resumen/`) con los criterios de la tabla. */
export const useSalidasMaquilaSummary = (params: Readonly<Record<string, string>>) =>
  useGuardedQuery(
    {
      queryKey: [...SALIDAS_MAQUILA_KEY, "resumen", params],
      queryFn: () => getSalidasMaquilaSummary(params),
      placeholderData: keepPreviousData,
      refetchOnMount: "always",
    },
    { toastId: "salidas-maquila-resumen-refetch-error" },
  );
