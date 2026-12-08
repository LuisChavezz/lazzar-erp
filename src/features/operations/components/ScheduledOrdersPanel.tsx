'use client';

import {
  useScheduledOrderFilterOptions,
  useScheduledOrdersTable,
} from '../hooks/useScheduledOrdersTable';
import { ScheduledOrdersTable } from './ScheduledOrdersTable';
import { MESA_CONTROL_LIST } from '../constants/listHeight';

const pluralize = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`;

/**
 * Vista de "Pedidos programados" (solo lectura), UNA fila por parcialidad, en
 * MODO SERVIDOR (`parcialidades/`, EC-1048): filtros, búsqueda, orden y página
 * viven en la URL, así que la página lo envuelve en `<Suspense>`. Se ven los
 * pedidos AUTORIZADA y EN PROCESO con programación, sin nada oculto por
 * defecto. La programación se hace desde "Pedidos"; sus mutaciones invalidan
 * el prefijo `["orders"]`, del que cuelga esta lista, así que se refresca sola.
 *
 * `puede_ver_importes` sale de `opciones/` (la misma consulta que alimenta los
 * filtros de encabezado). Hasta que se sabe, o si nunca carga, la columna de
 * importe no se monta (falla cerrado) y los criterios de importe de la URL se
 * envían tal cual: el endpoint los acepta y los ignora a quien no los ve.
 */
export function ScheduledOrdersPanel() {
  const filterOptions = useScheduledOrderFilterOptions();
  const puedeVerImportes = filterOptions.data?.puede_ver_importes;
  const table = useScheduledOrdersTable(puedeVerImportes);
  // Totales del conjunto FILTRADO (`count` = parcialidades, `total_pedidos` =
  // pedidos distintos), de la última respuesta: mientras llega una nueva se
  // conservan los anteriores, como las filas.
  const response = table.response;

  return (
    // Altura según la ventana (`listHeight.ts`): en pantallas altas la tabla
    // llena el panel y scrollea por dentro; en laptops mide ~7 filas y la
    // página scrollea.
    <div className={`${MESA_CONTROL_LIST.panel} flex flex-col gap-3`}>
      {response && (
        <p className="shrink-0 text-sm text-slate-500 dark:text-slate-400 tabular-nums" aria-live="polite">
          {pluralize(response.total_pedidos, 'pedido', 'pedidos')}
          <span className="mx-1.5 text-slate-400 dark:text-slate-500">·</span>
          {pluralize(response.count, 'parcialidad', 'parcialidades')}
        </p>
      )}
      <div className={MESA_CONTROL_LIST.region}>
        <ScheduledOrdersTable tableProps={table.tableProps} showAmounts={puedeVerImportes === true} />
      </div>
    </div>
  );
}
