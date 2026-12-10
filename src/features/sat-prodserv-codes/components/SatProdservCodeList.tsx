"use client";

import { SatCodeTable } from "@/src/features/sat/components/SatCodeTable";
import { satCodeTable } from "@/src/features/sat/utils/satCodeTable";
import { withUrlPrefix } from "@/src/features/products/utils/catalogListParams";

/**
 * En Configuración varias tablas en modo servidor comparten `/config`: el
 * prefijo evita que esta herede la búsqueda o la página que dejó otra. A nivel
 * de módulo: referencia estable.
 */
const SAT_PRODSERV_TABLE = withUrlPrefix(satCodeTable, "satps_");

/**
 * Claves SAT de Producto/Servicio (`/config`, vista "sat-prod-serv"). MODO
 * SERVIDOR (EC-1059): `GET /nucleo/sat/prod-serv/` pagina, busca y ordena; ya
 * no se descargan las 52 mil filas del catálogo.
 */
export default function SatProdservCodeList() {
  return (
    <SatCodeTable
      path="/nucleo/sat/prod-serv/"
      idField="id_sat_prodserv"
      definition={SAT_PRODSERV_TABLE}
      queryKeyPrefix="sat-prodserv-codes"
      toastId="sat-prodserv-codes-table-refetch-error"
    />
  );
}
