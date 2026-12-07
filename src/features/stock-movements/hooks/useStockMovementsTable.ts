"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { STOCK_MOVEMENTS_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { stockMovementsAdapter, stockMovementsTable } from "../constants/stockMovementsTable";
import {
  getStockMovementsFiltros,
  getStockMovementsPage,
  getStockMovementsResumen,
} from "../services/actions";

/**
 * Movimientos en MODO SERVIDOR: filtros, búsqueda, orden y página en la URL
 * (prefijo `mov_`); `ConfigDetailView` la envuelve en `<Suspense>`. Consulta
 * bajo `["stockMovements", "list", params]`, así que invalidar el prefijo
 * (`invalidateStockQueries`) refresca lista, tarjetas y catálogos.
 */
export const useStockMovementsTable = () =>
  useServerTable({
    definition: stockMovementsTable,
    queryKey: STOCK_MOVEMENTS_QUERY_KEY,
    queryFn: getStockMovementsPage,
    adapter: stockMovementsAdapter,
    toastId: "stock-movements-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar los movimientos. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar los movimientos.",
  });

/** Tarjetas del conjunto filtrado: los mismos criterios que la tabla, sin paginación. */
export const useStockMovementsResumen = (criteria: Record<string, string>) =>
  useGuardedQuery(
    {
      queryKey: [...STOCK_MOVEMENTS_QUERY_KEY, "resumen", criteria],
      queryFn: () => getStockMovementsResumen(criteria),
      // Al cambiar de filtro, los números anteriores se quedan hasta que llegan los nuevos.
      placeholderData: keepPreviousData,
    },
    { toastId: "stock-movements-resumen-refetch-error" },
  );

/** Tipos, usuarios y almacenes con movimientos (sin filtros), para los filtros de la tabla. */
export const useStockMovementsFiltros = () =>
  useGuardedQuery(
    { queryKey: [...STOCK_MOVEMENTS_QUERY_KEY, "filtros"], queryFn: getStockMovementsFiltros },
    { toastId: "stock-movements-filtros-refetch-error" },
  );
