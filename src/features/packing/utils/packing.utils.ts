import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import type { PackingsKpis } from "../interfaces/packing.interface";

/**
 * Textos de las tarjetas de KPIs. Las cifras las calcula el backend
 * (`GET /wms/packings/kpis/`, sin cancelados): aquí solo se les da formato.
 * `undefined` (cargando o sin respuesta) son guiones, nunca ceros que parezcan
 * datos.
 */
export const packingKpiTexts = (kpis: PackingsKpis | undefined) => ({
  lineas: kpis ? formatExactQuantityValue(kpis.total_lineas_empacadas) : "—",
  cajas: kpis ? formatExactQuantityValue(kpis.total_cajas) : "—",
  peso: kpis ? `${formatExactQuantityValue(kpis.peso_total)} kg` : "—",
});
