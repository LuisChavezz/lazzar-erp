"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import {
  TRANSFERENCIAS_KEY,
  stockTransfersAdapter,
  stockTransfersTable,
} from "../constants/stockTransfersTable";
import { getTransferenciasFiltros, getTransferenciasPage } from "../services/actions";

/**
 * Traspasos en MODO SERVIDOR: filtros, búsqueda, orden y página en la URL
 * (prefijo `tr_`); `ConfigDetailView` la envuelve en `<Suspense>`. Consulta
 * bajo `["transferencias", "list", params]`: invalidar `["transferencias"]`
 * refresca lista y catálogos.
 */
export const useStockTransfersTable = () =>
  useServerTable({
    definition: stockTransfersTable,
    queryKey: TRANSFERENCIAS_KEY,
    queryFn: getTransferenciasPage,
    adapter: stockTransfersAdapter,
    toastId: "stock-transfers-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar los traspasos. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los traspasos.",
  });

/** Almacenes, usuarios y estatus con traspasos (sin filtros), para los filtros de la tabla. */
export const useStockTransfersFiltros = () =>
  useGuardedQuery(
    { queryKey: [...TRANSFERENCIAS_KEY, "filtros"], queryFn: getTransferenciasFiltros },
    { toastId: "stock-transfers-filtros-refetch-error" },
  );
