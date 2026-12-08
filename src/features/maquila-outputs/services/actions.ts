import { v1_api } from "@/src/api/v1.api";
import type {
  CreateSalidaMaquilaBody,
  OpParaSalidaMaquila,
  SalidaMaquila,
  SalidaMaquilaFilters,
  SalidaMaquilaListItem,
} from "../interfaces/salida-maquila.interface";

import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";

const BASE = "/produccion/salidas-maquila/";

/**
 * Arreglo plano, sin paginar, más reciente primero. Acotado a las sucursales del
 * usuario. Lo usa la sección de SM del detalle de OP/OB/OR, que suma TODAS las
 * salidas de la orden (`yaEnviadas`).
 */
export const getSalidasMaquila = async (params: SalidaMaquilaFilters = {}): Promise<SalidaMaquilaListItem[]> => {
  const response = await v1_api.get<SalidaMaquilaListItem[]>(BASE, { params });
  return response.data;
};

/**
 * Una página del listado en MODO SERVIDOR (EC-1047): filtros, búsqueda, orden,
 * estatus de la pestaña y `limit`/`offset`, ya armados por
 * `salidaMaquilaListRequest`.
 */
export const getSalidasMaquilaPage = async (
  params: Readonly<Record<string, string | number>>,
): Promise<PaginatedListResponse<SalidaMaquilaListItem>> => {
  const response = await v1_api.get<PaginatedListResponse<SalidaMaquilaListItem>>(BASE, { params });
  return response.data;
};

/** `resumen/` (EC-1046): salidas por estatus con los filtros del listado salvo el estatus. */
export interface SalidasMaquilaSummary {
  total: { salidas: number };
  por_estatus: Array<{ estatus: string; estatus_display: string | null; salidas: number }>;
}

export const getSalidasMaquilaSummary = async (
  params: Readonly<Record<string, string>>,
): Promise<SalidasMaquilaSummary> => {
  const response = await v1_api.get<SalidasMaquilaSummary>(`${BASE}resumen/`, { params });
  return response.data;
};

export const getSalidaMaquila = async (id: number): Promise<SalidaMaquila> => {
  const response = await v1_api.get<SalidaMaquila>(`${BASE}${id}/`);
  return response.data;
};

export const createSalidaMaquila = async (body: CreateSalidaMaquilaBody): Promise<SalidaMaquila> => {
  const response = await v1_api.post<SalidaMaquila>(BASE, body);
  return response.data;
};

/** Solo desde ENVIADA y sin recepciones. El motivo es obligatorio (nucleo-erp#1355). */
export const cancelarSalidaMaquila = async (id: number, motivo: string): Promise<SalidaMaquila> => {
  const response = await v1_api.post<SalidaMaquila>(`${BASE}${id}/cancelar/`, { motivo });
  return response.data;
};

export const getOpParaSalidaMaquila = async (opId: number): Promise<OpParaSalidaMaquila> => {
  const response = await v1_api.get<OpParaSalidaMaquila>(`/produccion/orden-produccion/${opId}/`);
  return response.data;
};
