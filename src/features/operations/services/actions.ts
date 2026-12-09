import { v1_api } from "@/src/api/v1.api";
import {
  OperationsQuote,
  OperationsQuoteActionResponse,
  type OperationsQuoteFilterOptions,
  type OperationsQuoteListResponse,
} from "../interfaces/operations-quote.interface";
import type { QuoteKpis } from "@/src/features/quotes/interfaces/quote-list.interface";
import type {
  ScheduledParcialidadesFilterOptions,
  ScheduledParcialidadesPage,
} from "../interfaces/scheduled-parcialidad.interface";


/**
 * El listado COMPLETO, sin parámetros: sin `limit` el endpoint responde el
 * arreglo entero (`PaginacionOpcionalLimitOffset`). Lo usa el dashboard de
 * Mesa de Control (cola de autorización, actividad reciente, "Por Autorizar").
 */
export const getOperationsQuotes = async (): Promise<OperationsQuote[]> => {
  const response = await v1_api.get<OperationsQuote[]>("/ventas/mesa-control/");
  return response.data;
};

/**
 * Una página del listado (EC-1073): recibe los parámetros ya traducidos
 * (`toOperationsQuotesApiParams`) con `limit`/`offset`, así que responde
 * `{ count, next, previous, results }`.
 */
export const getOperationsQuotesPage = async (
  params: Record<string, string | number>,
): Promise<OperationsQuoteListResponse> => {
  const response = await v1_api.get<OperationsQuoteListResponse>("/ventas/mesa-control/", {
    params,
  });
  return response.data;
};

/**
 * Catálogos de los filtros de cliente, vendedor y moneda
 * (`mesa-control/opciones/`). No acepta parámetros (cualquiera → 400).
 */
export const getOperationsQuoteFilterOptions = async (): Promise<OperationsQuoteFilterOptions> => {
  const response = await v1_api.get<OperationsQuoteFilterOptions>("/ventas/mesa-control/opciones/");
  return response.data;
};

/**
 * `GET /ventas/mesa-control/kpis/` (EC-1061): el MISMO payload que
 * `cotizaciones/kpis/`, con el alcance de Mesa de Control (toda la empresa
 * para el operador de mesa) y los cinco estatus, no solo los 2 y 5 del
 * listado. Sin parámetros: todas las cotizaciones (cualquier parámetro que no
 * sea un filtro del listado responde 400).
 */
export const getOperationsQuoteKpis = async (): Promise<QuoteKpis> => {
  const response = await v1_api.get<QuoteKpis>("/ventas/mesa-control/kpis/");
  return response.data;
};

export const approveOperationsQuote = async (
  id: number
): Promise<OperationsQuoteActionResponse> => {
  const response = await v1_api.post<OperationsQuoteActionResponse>(
    `/ventas/mesa-control/${id}/autorizar/`
  );
  return response.data;
};

/**
 * `comentario` es OBLIGATORIO en el backend (vacío o solo espacios → 400
 * `{comentario}`) y queda como `motivo_rechazo` y como entrada `RECHAZO` del
 * historial. El backend lo recorta; no tiene longitud máxima.
 */
export const rejectOperationsQuote = async (
  id: number,
  comentario: string
): Promise<OperationsQuoteActionResponse> => {
  const response = await v1_api.post<OperationsQuoteActionResponse>(
    `/ventas/mesa-control/${id}/rechazar/`,
    { comentario }
  );
  return response.data;
};

// Aceptar/rechazar cambios van por /ventas/mesa-control/{id}/..., como el
// resto de este archivo. La acción es la misma en /ventas/cotizaciones/
// (`MesaControlViewSet` la hereda) y ambas exigen mesa de control, pero ese
// recurso acota a las cotizaciones del propio VENDEDOR para quien no es admin
// de empresa: un usuario de mesa de control no admin recibía 404. El de
// mesa-control acota por empresa y estatus [2, 5], que incluye el 5.
export const acceptChangesOperationsQuote = async (
  id: number
): Promise<OperationsQuoteActionResponse> => {
  const response = await v1_api.post<OperationsQuoteActionResponse>(
    `/ventas/mesa-control/${id}/aceptar-cambios/`
  );
  return response.data;
};

export const rejectChangesOperationsQuote = async (
  id: number
): Promise<OperationsQuoteActionResponse> => {
  const response = await v1_api.post<OperationsQuoteActionResponse>(
    `/ventas/mesa-control/${id}/rechazar-cambios/`
  );
  return response.data;
};

/**
 * Una página de "Pedidos programados" (`GET /ventas/pedidos/parcialidades/`,
 * EC-1048): una fila por parcialidad, siempre paginada (`limit` 50 por
 * defecto, tope 500). Recibe los parámetros ya traducidos
 * (`toScheduledParcialidadesApiParams`): el endpoint responde 400 a cualquier
 * parámetro fuera de su lista blanca.
 */
export const getScheduledParcialidadesPage = async (
  params: Record<string, string | number>,
): Promise<ScheduledParcialidadesPage> => {
  const response = await v1_api.get<ScheduledParcialidadesPage>("/ventas/pedidos/parcialidades/", {
    params,
  });
  return response.data;
};

/** Catálogos de los filtros de encabezado (`parcialidades/opciones/`, sin parámetros). */
export const getScheduledParcialidadesFilterOptions =
  async (): Promise<ScheduledParcialidadesFilterOptions> => {
    const response = await v1_api.get<ScheduledParcialidadesFilterOptions>(
      "/ventas/pedidos/parcialidades/opciones/",
    );
    return response.data;
  };
