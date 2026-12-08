"use client";

import { DataTable } from "@/src/components/DataTable";
import { MESA_CONTROL_LIST } from "@/src/features/operations/constants/listHeight";
import { getOperationsCustomerColumns } from "./OperationsCustomerColumns";
import { useMesaCustomersTable } from "../hooks/useMesaCustomersTable";

/**
 * Clientes de Mesa de Control en MODO SERVIDOR: búsqueda, orden y página los
 * resuelve el backend (`GET /terceros/clientes/`, como Ventas) y viven en la
 * URL, así que la página lo envuelve en `<Suspense>`. Solo búsqueda y orden
 * por columna: el endpoint no acepta filtros. La tabla se monta siempre:
 * carga, error y vacío los alterna `DataTable` en su cuerpo.
 */
export const OperationsCustomerList = () => {
  const table = useMesaCustomersTable();

  // Altura según la ventana (`listHeight.ts`): en pantallas altas la tabla
  // llena el panel y scrollea por dentro; en laptops mide ~7 filas y la
  // página scrollea.
  return (
    <div className={`${MESA_CONTROL_LIST.panel} flex flex-col gap-3`}>
      <div className={MESA_CONTROL_LIST.region}>
        <DataTable
          columns={getOperationsCustomerColumns()}
          {...table.tableProps}
          // Identidad de la fila por registro, no por posición en la página.
          getRowId={(row) => String(row.id)}
          fillHeight
          fillHeightBodyClassName={MESA_CONTROL_LIST.body}
          searchPlaceholder="Buscar por nombre, RFC, contacto, correo o teléfono…"
          emptyMessage="No hay clientes."
          errorTitle="Error al cargar los clientes"
          loadingAriaLabel="Cargando clientes"
        />
      </div>
    </div>
  );
};
