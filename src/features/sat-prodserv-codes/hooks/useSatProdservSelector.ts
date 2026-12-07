import { createSatCodeHooks } from "@/src/features/sat/hooks/createSatCodeHooks";

/**
 * Claves SAT de Producto/Servicio SIN descargar el catálogo (52 mil filas,
 * EC-1041): búsqueda en el servidor para el selector y la clave guardada por
 * su id. `useSatProdServCodes` (el catálogo completo) queda solo para su vista
 * en Configuración.
 */
const satProdservHooks = createSatCodeHooks({
  path: "/nucleo/sat/prod-serv/",
  idField: "id_sat_prodserv",
  queryKeyPrefix: "sat-prodserv-codes",
  noun: "claves de producto o servicio",
});

export const useSatProdservSearchField = satProdservHooks.useSearchField;
export const useSatProdservCode = satProdservHooks.useCode;
