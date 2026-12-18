import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import type { Position, PositionPayload } from "../interfaces/position.interface";
import type {
  PositionSelectorFilters,
  PositionSelectorItem,
  PositionSelectorParams,
} from "../interfaces/position-selector.interface";

/**
 * Listado COMPLETO de puestos (con `descripcion`, ~150 KB). Solo para la
 * pantalla de Puestos; las demás usan `getPositionSelector` (EC-1037).
 */
export const getPositions = async (): Promise<Position[]> => {
  const { data } = await v1_api.get<Position[]>("/hr/puestos/");
  return data;
};

/** Detalle de un puesto: la única respuesta que trae `salario_base` fuera del listado. */
export const getPosition = async (id: number): Promise<Position> => {
  const { data } = await v1_api.get<Position>(`/hr/puestos/${id}/`);
  return data;
};

/**
 * Selector ligero de puestos (`GET /hr/puestos/selector/`, EC-1036): sin
 * `descripcion` ni `salario_base`, siempre paginado (50 por defecto, tope 500).
 */
export const getPositionSelector = async (
  params: PositionSelectorParams,
): Promise<PaginatedListResponse<PositionSelectorItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<PositionSelectorItem>>(
    "/hr/puestos/selector/",
    { params: toCatalogSelectorQuery(params) },
  );
  return data;
};

/**
 * TODOS los puestos que cumplen los filtros, en una sola petición
 * (`limit=all`, EC-1147). Solo lo aceptan los selectores de RH: los demás
 * `selector/` del ERP responden 400, por eso `"all"` no está en sus parámetros.
 */
export const getAllPositionSelector = async (
  filters: PositionSelectorFilters,
): Promise<PaginatedListResponse<PositionSelectorItem>> => {
  const { data } = await v1_api.get<PaginatedListResponse<PositionSelectorItem>>(
    "/hr/puestos/selector/",
    { params: { ...toCatalogSelectorQuery(filters), limit: "all" } },
  );
  return data;
};

export const createPosition = async (position: PositionPayload): Promise<Position> => {
  const { data } = await v1_api.post<Position>("/hr/puestos/", position);
  return data;
};

/**
 * Edición parcial: PATCH, nunca PUT.
 *
 * Hoy el payload cubre casi todo `Puesto` y solo omite `activo`, pero con PUT
 * cualquier campo que el backend agregue y este frontend no administre se
 * vaciaría en silencio en cada edición. Con PATCH lo ausente se conserva.
 * Mismo criterio que en empleados y áreas.
 */
export const updatePosition = async (
  id: number,
  position: PositionPayload
): Promise<Position> => {
  const { data } = await v1_api.patch<Position>(`/hr/puestos/${id}/`, position);
  return data;
};

export const deletePosition = async (id: number): Promise<void> => {
  await v1_api.delete(`/hr/puestos/${id}/`);
};
