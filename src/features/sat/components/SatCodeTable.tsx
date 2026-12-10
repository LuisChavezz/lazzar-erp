"use client";

import { DataTable } from "@/src/components/DataTable";
import { useSatCodeTable, type UseSatCodeTableOptions } from "../hooks/useSatCodeTable";
import { satCodeColumns } from "./SatCodeColumns";

/**
 * Listado de un catálogo SAT en Configuración, en MODO SERVIDOR (EC-1059):
 * búsqueda, orden y página los resuelve el endpoint del catálogo y su estado
 * vive en la URL con el prefijo de la vista, así que `ConfigDetailView` la
 * envuelve en `<Suspense>`. Solo lectura: sin acciones por fila.
 */
export function SatCodeTable(props: UseSatCodeTableOptions) {
  const table = useSatCodeTable(props);

  return (
    <DataTable
      columns={satCodeColumns}
      {...table.tableProps}
      // Identidad de la fila por registro, no por posición en la página.
      getRowId={(row) => String(row.id)}
      searchPlaceholder="Buscar por código o descripción..."
      errorTitle="Error al cargar claves SAT"
      loadingAriaLabel="Cargando claves SAT"
    />
  );
}
