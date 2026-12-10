"use client";

import { useServerTable, type ServerTableRequest } from "@/src/hooks/useServerTable";
import type { ServerTableDefinition } from "@/src/utils/serverTableParams";
import { getSatCodesPage, type SatCodeCatalog } from "../services/satCodeCatalog";
import { satCodeTable, satCodeTableAdapter } from "../utils/satCodeTable";

export interface UseSatCodeTableOptions extends SatCodeCatalog {
  /**
   * `satCodeTable` con el prefijo de URL de la vista (`withUrlPrefix`), creada
   * a nivel de módulo: debe ser una referencia estable.
   */
  definition: ServerTableDefinition<typeof satCodeTable.filters>;
  /**
   * Prefijo de las llaves del catálogo (`"sat-prodserv-codes"`). La tabla vive
   * en `[prefijo, "table", "list", params]`, aparte de las de los selectores de
   * Productos (`[prefijo, "selector" | "detail", …]`, `createSatCodeHooks`).
   */
  queryKeyPrefix: string;
  toastId: string;
}

/**
 * Listado de un catálogo SAT en MODO SERVIDOR (EC-1059): búsqueda (`q`), orden
 * y página en la URL (`useServerTable`), así que quien la monta la envuelve en
 * `<Suspense>`. Nunca descarga el catálogo completo: el adaptador siempre manda
 * `limit`. Catálogo de solo lectura: nada la invalida.
 */
export const useSatCodeTable = ({
  definition,
  queryKeyPrefix,
  toastId,
  ...catalog
}: UseSatCodeTableOptions) =>
  useServerTable({
    definition,
    queryKey: [queryKeyPrefix, "table"],
    queryFn: (params: ServerTableRequest) => getSatCodesPage(catalog, params),
    adapter: satCodeTableAdapter,
    toastId,
    refetchErrorMessage: "No se pudieron actualizar las claves SAT. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las claves SAT.",
  });
