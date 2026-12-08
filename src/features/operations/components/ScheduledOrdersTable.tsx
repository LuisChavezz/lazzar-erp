'use client';

import { DataTable } from '@/src/components/DataTable';
import type { useScheduledOrdersTable } from '../hooks/useScheduledOrdersTable';
import { getScheduledOrderColumns } from './ScheduledOrderColumns';
import { MESA_CONTROL_LIST } from '../constants/listHeight';

interface ScheduledOrdersTableProps {
  /** `tableProps` de `useScheduledOrdersTable` (modo servidor). */
  tableProps: ReturnType<typeof useScheduledOrdersTable>['tableProps'];
  /** ¿Se montan la columna, el filtro y el orden de importe? */
  showAmounts: boolean;
  /** "Actualizar datos": la lista y los catálogos de los filtros juntos. */
  onRefetch?: () => Promise<unknown>;
}

/**
 * Tabla de "Pedidos programados" en MODO SERVIDOR — hermana de
 * `OperationsOrderTable`, solo lectura, con UNA fila por parcialidad (`id` =
 * pedido + índice). Se monta SIEMPRE: carga, error y vacío los alterna
 * `DataTable` en su cuerpo, con el toolbar y los filtros de encabezado montados.
 */
export function ScheduledOrdersTable({
  tableProps,
  showAmounts,
  onRefetch,
}: ScheduledOrdersTableProps) {
  const columns = getScheduledOrderColumns({ showAmounts });

  return (
    <DataTable
      columns={columns}
      {...tableProps}
      onRefetch={onRefetch ?? tableProps.onRefetch}
      getRowId={(row) => row.id}
      searchPlaceholder="Folio, OC, cliente, destino…"
      fillHeight
      fillHeightBodyClassName={MESA_CONTROL_LIST.body}
      emptyMessage="No hay parcialidades programadas."
      errorTitle="Error al cargar pedidos programados"
      loadingAriaLabel="Cargando pedidos programados"
    />
  );
}
