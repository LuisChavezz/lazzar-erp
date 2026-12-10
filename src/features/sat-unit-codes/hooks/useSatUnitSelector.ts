import { createSatCodeHooks } from "@/src/features/sat/hooks/createSatCodeHooks";

/**
 * Claves SAT de Unidad SIN descargar el catálogo (EC-1041): búsqueda en el
 * servidor para el selector y la clave guardada por su id.
 * Su listado en Configuración es `SatUnitCodeList` (EC-1059).
 */
const satUnitHooks = createSatCodeHooks({
  path: "/nucleo/sat/unidades/",
  idField: "id_sat_unidad",
  queryKeyPrefix: "sat-unit-codes",
  noun: "claves de unidad",
});

export const useSatUnitSearchField = satUnitHooks.useSearchField;
export const useSatUnitCode = satUnitHooks.useCode;
