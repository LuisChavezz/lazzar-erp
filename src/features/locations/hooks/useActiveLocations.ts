"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { LOCATIONS_KEY } from "../constants/locationsTable";
import type { Location } from "../interfaces/location.interface";
import { getActiveLocationsByWarehouse, getActiveLocationsTotal } from "../services/actions";

/**
 * Ubicaciones ACTIVAS de UN almacén (`?almacen=&estatus=ACTIVO`, sin paginar),
 * para el selector de ubicación de los formularios de movimiento y traspaso.
 * Una llave por almacén bajo el prefijo `["locations"]`, que alta, edición y
 * baja invalidan. Con `almacen <= 0` (sin elegir) la consulta no corre.
 *
 * Devuelve `data` tal cual (`undefined` hasta cargar), para distinguir "aún
 * no llega" de "el almacén no tiene ubicaciones activas".
 */
export const useActiveLocationsByWarehouse = (almacen: number) =>
  useGuardedQuery(
    {
      queryKey: [...LOCATIONS_KEY, "por-almacen", almacen],
      queryFn: () => getActiveLocationsByWarehouse(almacen),
      enabled: almacen > 0,
    },
    { toastId: "active-locations-refetch-error" },
  );

/**
 * Total de ubicaciones activas visibles (`?estatus=ACTIVO&limit=1` → `count`),
 * para el aviso de prerrequisitos del formulario de movimientos. `undefined`
 * hasta cargar.
 */
export const useActiveLocationsTotal = () =>
  useGuardedQuery(
    { queryKey: [...LOCATIONS_KEY, "activas-total"], queryFn: getActiveLocationsTotal },
    { toastId: "active-locations-total-refetch-error" },
  );

/**
 * Etiqueta de una ubicación en un selector: `P<pasillo> · R<rack>`, más
 * `N<nivel>` y la posición cuando existen. Sin ellos, dos ubicaciones del mismo
 * pasillo y rack se veían iguales.
 */
export const locationOptionLabel = (location: Pick<Location, "pasillo" | "rack" | "nivel" | "posicion">) =>
  [
    `P${location.pasillo}`,
    `R${location.rack}`,
    location.nivel?.trim() ? `N${location.nivel}` : null,
    location.posicion?.trim() || null,
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * Opciones del selector de ubicación de un almacén (`locationOptionLabel`).
 * `isLoading` solo con un almacén elegido; `isError` solo si la lista de ese
 * almacén nunca cargó (un refetch fallido conserva las opciones).
 */
export const useActiveLocationOptions = (almacen: number) => {
  const { data, isLoading, isInitialError } = useActiveLocationsByWarehouse(almacen);
  return {
    options: (data ?? []).map((location) => ({
      value: location.id_ubicacion,
      label: locationOptionLabel(location),
    })),
    isLoading,
    isError: isInitialError,
  };
};

/**
 * Texto de la opción vacía del selector de ubicación según su estado: sin
 * almacén, cargando, con error, sin ubicaciones activas o con ellas.
 */
export const locationPlaceholder = ({
  almacenId,
  noWarehouseLabel,
  isLoading,
  isError,
  count,
  readyLabel,
}: {
  almacenId: number;
  noWarehouseLabel: string;
  isLoading: boolean;
  isError: boolean;
  count: number;
  readyLabel: string;
}): string => {
  if (almacenId <= 0) return noWarehouseLabel;
  if (isLoading) return "Cargando ubicaciones...";
  if (isError) return "No se pudieron cargar las ubicaciones";
  if (count === 0) return "Sin ubicaciones activas en este almacén";
  return readyLabel;
};
