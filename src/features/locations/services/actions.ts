import { v1_api } from "@/src/api/v1.api";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type {
  Location,
  LocationCreate,
  LocationPatch,
  LocationsFiltros,
} from "@/src/features/locations/interfaces/location.interface";

/**
 * Página del listado de ubicaciones (`GET /inventarios/ubicaciones/?limit=
 * &offset=`, EC-1038). Filtros, `search` y `ordering` llegan validados desde
 * `useServerTable`.
 */
export const getLocationsPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<Location>> => {
  const { data } = await v1_api.get<PaginatedListResponse<Location>>("/inventarios/ubicaciones/", {
    params: { ...params, vista: "lista" },
  });
  return data;
};

/**
 * Almacenes, sucursales, estatus y tipos con ubicaciones, para los filtros. SIN
 * filtros: el backend acota sus catálogos con los que reciba.
 */
export const getLocationsFiltros = async (): Promise<LocationsFiltros> => {
  const { data } = await v1_api.get<LocationsFiltros>("/inventarios/ubicaciones/filtros/");
  return data;
};

/**
 * Ubicaciones ACTIVAS de un almacén, para los selectores de los formularios de
 * movimiento y traspaso: `?almacen=&estatus=ACTIVO` sin `limit` devuelve el
 * arreglo plano con solo lo que el selector ofrece (EC-1038), en vez de bajar
 * todas y filtrar en el navegador.
 */
export const getActiveLocationsByWarehouse = async (almacen: number): Promise<Location[]> => {
  const { data } = await v1_api.get<Location[]>("/inventarios/ubicaciones/", {
    params: { almacen, estatus: "ACTIVO" },
  });
  return data;
};

/** ¿Cuántas ubicaciones activas hay? Una fila (`limit=1`) basta para leer `count`. */
export const getActiveLocationsTotal = async (): Promise<number> => {
  const { data } = await v1_api.get<PaginatedListResponse<Location>>("/inventarios/ubicaciones/", {
    params: { estatus: "ACTIVO", limit: 1 },
  });
  return data.count;
};

export const createLocation = async (location: LocationCreate): Promise<Location> => {
  const { data } = await v1_api.post<Location>("/inventarios/ubicaciones/", location);
  return data;
};

/** PATCH y no PUT: ver `LocationPatch`. */
export const updateLocation = async (id: number, changes: LocationPatch): Promise<Location> => {
  const { data } = await v1_api.patch<Location>(`/inventarios/ubicaciones/${id}/`, changes);
  return data;
};

export const deleteLocation = async (id: number): Promise<void> => {
  await v1_api.delete(`/inventarios/ubicaciones/${id}/`);
};
