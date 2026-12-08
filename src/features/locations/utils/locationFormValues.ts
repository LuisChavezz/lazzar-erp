import type { LocationFormValues } from "../schemas/location.schema";
import type { Location } from "../interfaces/location.interface";

/** Valores vacíos de una ubicación (sin almacén preseleccionado). */
export const EMPTY_LOCATION_VALUES: LocationFormValues = {
  almacen: 0,
  pasillo: "",
  rack: "",
  estatus: "ACTIVO",
};

/**
 * Valores con que arranca la EDICIÓN de una ubicación. No dependen del almacén
 * preseleccionado del alta (EC-1069): el formulario se resetea con cada
 * `editValues` nuevo, y depender de él borraba lo escrito cuando la sucursal
 * terminaba de cargar. Un almacén que ya no está activo queda en `0`.
 */
export const locationEditValues = (
  locationToEdit: Location | null | undefined,
  activeWarehouses: readonly { id_almacen: number }[],
): LocationFormValues => {
  if (!locationToEdit) return EMPTY_LOCATION_VALUES;
  const hasWarehouse = activeWarehouses.some(
    (warehouse) => warehouse.id_almacen === locationToEdit.almacen,
  );
  return {
    almacen: hasWarehouse ? locationToEdit.almacen : 0,
    pasillo: locationToEdit.pasillo,
    rack: locationToEdit.rack,
    estatus: locationToEdit.estatus,
  };
};
