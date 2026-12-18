'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import KpiGrid, { KpiGridSkeleton } from '@/src/components/KpiGrid';
import { SectionErrorNotice } from '@/src/components/SectionErrorNotice';
import {
  ORDERS_QUERY_KEY,
  pedidoFilterOptionsQueryKey,
} from '@/src/features/orders/constants/ordersQueryKeys';
import { usePedidoKpisMesa, usePedidosTable } from '@/src/features/orders/hooks/usePedidosTable';
import type { PedidoListItem } from '@/src/features/orders/interfaces/order.interface';
import { mesaPedidosTable } from '@/src/features/orders/utils/pedidoListParams';
import { PedidoProgramacionDialog } from '@/src/features/orders/components/PedidoProgramacionDialog';
import { PedidoCancelDialog } from '@/src/features/orders/components/PedidoCancelDialog';
import { PedidoRetenerDialog } from '@/src/features/orders/components/PedidoRetenerDialog';
import { PedidoLiberarDialog } from '@/src/features/orders/components/PedidoLiberarDialog';
import { OperationsOrderTable } from './OperationsOrderTable';
import { MESA_CONTROL_KPI_COLUMNS, MESA_CONTROL_KPI_LIST } from '../constants/listHeight';
import { buildMesaPedidoKpis } from '../utils/mesaPedidoKpis';

/**
 * Mesa de Control de Pedidos en MODO SERVIDOR: filtros, búsqueda, orden y
 * página los resuelve el backend y viven en la URL (`mesaPedidosTable`), así
 * que la página lo envuelve en `<Suspense>`. Los indicadores salen de
 * `kpis-mesa/` con los mismos criterios que la tabla.
 */
export function OperationsOrderPanel() {
  // `puede_ver_importes` sale de los indicadores (`kpis-mesa/`), que dependen
  // de los criterios de la tabla, y la tabla lo necesita para quitar los
  // criterios de importe: se guarda en estado y se ajusta en el render en
  // cuanto llega (el patrón de "ajustar estado al cambiar una entrada", como en
  // `useServerTable`). Los indicadores conservan la respuesta anterior mientras
  // llega la nueva (`keepPreviousData`), así que la bandera no parpadea al
  // filtrar. Hasta que se sabe, o si los indicadores nunca cargan, la columna
  // de importe no se monta y sus criterios no se envían: la regla vive en
  // `usePedidosTable` (`showAmounts`).
  const [puedeVerImportes, setPuedeVerImportes] = useState<boolean | undefined>(undefined);
  const table = usePedidosTable({
    definition: mesaPedidosTable,
    queryKey: ORDERS_QUERY_KEY,
    puedeVerImportes,
    requireCurrency: true,
    toastId: 'mesa-pedidos-table-refetch-error',
    // EC-694/695: la vista por defecto se conserva 30 min en caché.
    cacheDefaultView: true,
  });
  const kpis = usePedidoKpisMesa(table.criteria);
  const kpisFlag = kpis.data?.puede_ver_importes;
  if (kpisFlag !== undefined && kpisFlag !== puedeVerImportes) setPuedeVerImportes(kpisFlag);
  const { showAmounts } = table;
  const queryClient = useQueryClient();

  // El estado del diálogo vive aquí, no en la celda, para que sobreviva si el
  // renglón sale de la página o de la vista filtrada.
  const [selectedOrderForSchedule, setSelectedOrderForSchedule] =
    useState<PedidoListItem | null>(null);
  // Al cancelarse, la fila SALE del listado: por eso el diálogo vive aquí y se
  // monta siempre (`PedidoCancelDialog` conserva su copia del pedido).
  const [selectedOrderForCancel, setSelectedOrderForCancel] =
    useState<PedidoListItem | null>(null);
  // Retener / Liberar: montados siempre, como el de cancelar (la fila puede
  // salir de una vista filtrada por `retenido` al cambiar).
  const [selectedOrderForRetener, setSelectedOrderForRetener] =
    useState<PedidoListItem | null>(null);
  const [selectedOrderForLiberar, setSelectedOrderForLiberar] =
    useState<PedidoListItem | null>(null);

  // "Actualizar datos" relee la lista y los indicadores juntos, para que
  // tarjetas y tabla no muestren cifras de momentos distintos, y los catálogos
  // de los filtros: sin el de moneda no hay rango ni orden por importe.
  const { onRefetch } = table.tableProps;
  const handleRefetch = onRefetch
    ? () =>
        Promise.all([
          onRefetch(),
          queryClient.invalidateQueries({ queryKey: [...ORDERS_QUERY_KEY, 'kpis-mesa'] }),
          queryClient.invalidateQueries({ queryKey: pedidoFilterOptionsQueryKey(false) }),
        ])
    : undefined;

  return (
    // Altura según la ventana y el ancho del listado (`listHeight.ts`): con
    // espacio, los KPIs conservan su alto y la tabla llena el resto
    // (`fillHeight`) y scrollea por dentro, sin scroll de página; en laptops la
    // tabla mide ~7 filas y la página scrollea. El contenedor exterior es el que
    // mide la container query del umbral.
    <div className={MESA_CONTROL_KPI_LIST.container}>
    <div className={`${MESA_CONTROL_KPI_LIST.panel} flex flex-col gap-4`}>
      {/* Indicadores con consulta PROPIA: si fallan, la tabla y su toolbar
          siguen; un refetch fallido conserva las cifras y avisa por toast. */}
      <div className="shrink-0">
        {kpis.data ? (
          <KpiGrid compact columns={MESA_CONTROL_KPI_COLUMNS} items={buildMesaPedidoKpis(kpis.data)} />
        ) : kpis.isInitialError ? (
          // Solo si nunca cargaron: un refetch fallido conserva las cifras y
          // avisa por toast (`useGuardedQuery`).
          <SectionErrorNotice
            title="No se pudieron cargar los indicadores"
            message="La lista de pedidos sigue disponible."
            onRetry={() => void kpis.refetch()}
            isRetrying={kpis.isFetching}
          />
        ) : (
          <KpiGridSkeleton compact columns={MESA_CONTROL_KPI_COLUMNS} count={6} />
        )}
      </div>

      <div className={MESA_CONTROL_KPI_LIST.region}>
      <OperationsOrderTable
        tableProps={table.tableProps}
        showAmounts={showAmounts}
        onProgramar={setSelectedOrderForSchedule}
        onCancel={setSelectedOrderForCancel}
        onRetener={setSelectedOrderForRetener}
        onLiberar={setSelectedOrderForLiberar}
        onRefetch={handleRefetch}
      />
      </div>

      {selectedOrderForSchedule && (
        <PedidoProgramacionDialog
          key={`schedule-${selectedOrderForSchedule.id}`}
          open
          onOpenChange={(open) => {
            if (!open) setSelectedOrderForSchedule(null);
          }}
          order={selectedOrderForSchedule}
        />
      )}

      <PedidoCancelDialog
        pedido={selectedOrderForCancel}
        onClose={() => setSelectedOrderForCancel(null)}
      />
      <PedidoRetenerDialog
        pedido={selectedOrderForRetener}
        onClose={() => setSelectedOrderForRetener(null)}
      />
      <PedidoLiberarDialog
        pedido={selectedOrderForLiberar}
        onClose={() => setSelectedOrderForLiberar(null)}
      />
    </div>
    </div>
  );
}
