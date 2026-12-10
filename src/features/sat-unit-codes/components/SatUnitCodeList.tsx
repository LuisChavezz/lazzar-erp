"use client";

import { SatCodeTable } from "@/src/features/sat/components/SatCodeTable";
import { satCodeTable } from "@/src/features/sat/utils/satCodeTable";
import { withUrlPrefix } from "@/src/features/products/utils/catalogListParams";

/**
 * En Configuración varias tablas en modo servidor comparten `/config`: el
 * prefijo evita que esta herede la búsqueda o la página que dejó otra. A nivel
 * de módulo: referencia estable.
 */
const SAT_UNITS_TABLE = withUrlPrefix(satCodeTable, "satu_");

/**
 * Claves SAT de Unidad (`/config`, vista "sat-unit-codes"). MODO SERVIDOR
 * (EC-1059), como prod-serv: `GET /nucleo/sat/unidades/` pagina, busca y
 * ordena; ya no se descarga el catálogo completo.
 */
export default function SatUnitCodeList() {
  return (
    <SatCodeTable
      path="/nucleo/sat/unidades/"
      idField="id_sat_unidad"
      definition={SAT_UNITS_TABLE}
      queryKeyPrefix="sat-unit-codes"
      toastId="sat-unit-codes-table-refetch-error"
    />
  );
}
