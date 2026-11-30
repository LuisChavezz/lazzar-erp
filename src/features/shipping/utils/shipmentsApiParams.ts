import { SHIPMENT_PIEZAS_RANGES } from "../constants/shipmentsTable";

/**
 * Parámetros de la tabla → parámetros del endpoint: `rango_piezas` se sustituye
 * por sus `piezas_min`/`piezas_max` y el resto pasa igual. La lista y la
 * exportación usan esta misma traducción, así que `rango_piezas` nunca llega al
 * backend.
 */
export const shipmentsApiParams = (
  params: Readonly<Record<string, string | number>>,
): Record<string, string | number> => {
  const { rango_piezas, ...rest } = params;
  const range = SHIPMENT_PIEZAS_RANGES.find((option) => option.value === rango_piezas);
  return { ...rest, ...range?.params };
};
