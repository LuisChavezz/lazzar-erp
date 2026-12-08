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

/** Los criterios sin lo que `resumen/` no usa (`criteria` ya no trae paginación ni `vista`). */
const resumenParams = (criteria: Record<string, string>): Record<string, string> => {
  const params = { ...criteria };
  delete params.ordering;
  return params;
};

/**
 * Tarjetas del conjunto filtrado: los mismos filtros y búsqueda que la tabla,
 * sin orden ni paginación. `ordering` se quita ANTES de armar la llave: el
 * backend lo ignora en `resumen/`, y con él en la llave cada cambio de orden
 * pediría las mismas tarjetas otra vez.
 */
export const useStockMovementsResumen = (criteria: Record<string, string>) => {
  const params = resumenParams(criteria);
  return useGuardedQuery(
    {
      queryKey: [...STOCK_MOVEMENTS_QUERY_KEY, "resumen", params],
      queryFn: () => getStockMovementsResumen(params),
      // Al cambiar de filtro, los números anteriores se quedan hasta que llegan los nuevos.
      placeholderData: keepPreviousData,
    },
    { toastId: "stock-movements-resumen-refetch-error" },
  );
};

/** Tipos, usuarios, almacenes y sucursales con movimientos (sin filtros), para los filtros de la tabla. */
export const useStockMovementsFiltros = () =>
  useGuardedQuery(
    { queryKey: [...STOCK_MOVEMENTS_QUERY_KEY, "filtros"], queryFn: getStockMovementsFiltros },
    { toastId: "stock-movements-filtros-refetch-error" },
  );
