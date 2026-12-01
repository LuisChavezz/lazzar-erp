"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { pedidoProveedorApiParams } from "@/src/features/receipts/utils/receiptsApiParams";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  QUALITY_INSPECTIONS_FILTROS_KEY,
  QUALITY_INSPECTIONS_KEY,
  QUALITY_INSPECTIONS_RESUMEN_KEY,
  qualityInspectionsTable,
} from "../constants/qualityInspectionsTable";
import type { QualityInspection } from "../interfaces/quality-inspection.interface";
import {
  getQualityInspectionsFiltros,
  getQualityInspectionsPage,
  getQualityInspectionsResumen,
} from "../services/actions";
import { fetchAllQualityInspections, qualityFiltrosParams } from "../utils/qualityInspectionsCriteria";

// A nivel de módulo: referencias estables entre renders.
const inspectionsAdapter = limitOffsetAdapter<QualityInspection>();
const getPage = (params: Record<string, string | number>) =>
  getQualityInspectionsPage(pedidoProveedorApiParams(params));

/**
 * "Inspeccionadas" en MODO SERVIDOR: filtros, búsqueda, orden y página en la
 * URL. La ruta la envuelve en `<Suspense>` y solo se monta con su pestaña
 * abierta.
 */
export const useQualityInspectionsTable = () =>
  useServerTable({
    definition: qualityInspectionsTable,
    queryKey: QUALITY_INSPECTIONS_KEY,
    queryFn: getPage,
    adapter: inspectionsAdapter,
    toastId: "quality-inspections-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar las inspecciones. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las inspecciones.",
  });

/** Todas las filas de la vista actual. Lee la URL al llamarla, como `fetchAllRows`. */
export const fetchAllInspectionsInView = () =>
  fetchAllQualityInspections(new URLSearchParams(window.location.search), getPage, inspectionsAdapter);

/**
 * Opciones de los filtros de encabezado. Cada lista de `filtros/` aplica la
 * búsqueda y los demás filtros, así que se piden con los de la URL; mientras
 * llegan las nuevas se conservan las anteriores.
 */
export const useQualityInspectionsFiltros = () => {
  const params = qualityFiltrosParams(useSearchParams());
  return useGuardedQuery(
    {
      queryKey: [...QUALITY_INSPECTIONS_FILTROS_KEY, params],
      queryFn: () => getQualityInspectionsFiltros(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
    },
    { toastId: "quality-inspections-filtros-refetch-error" },
  );
};

/** Total de inspecciones, para el contador de la pestaña: sin filtros. */
export const useQualityInspectionsResumen = () =>
  useGuardedQuery(
    { queryKey: QUALITY_INSPECTIONS_RESUMEN_KEY, queryFn: getQualityInspectionsResumen },
    { toastId: "quality-inspections-resumen-refetch-error" },
  );
