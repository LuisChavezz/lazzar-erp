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
 * Valores con que arranca la EDICIÓN de una ubicación: los guardados, tal cual.
 * No dependen del almacén preseleccionado del alta (EC-1069) ni del catálogo de
 * almacenes (EC-1165): un almacén que ya no está activo lo vacía el formulario,
 * solo en ese campo, cuando carga el catálogo (`useCatalogFieldValue`).
 */
export const locationEditValues = (
  locationToEdit: Location | null | undefined,
): LocationFormValues => {
  if (!locationToEdit) return EMPTY_LOCATION_VALUES;
  return {
    almacen: locationToEdit.almacen,
    pasillo: locationToEdit.pasillo,
    rack: locationToEdit.rack,
    estatus: locationToEdit.estatus,
  };
};
