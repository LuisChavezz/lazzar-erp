"use client";

import { StatusBadge } from "@/src/components/StatusBadge";
import { CancellationInfo } from "@/src/components/CancellationInfo";
import { isWorkOrderTerminal } from "@/src/utils/workOrderStatusEdit";
import {
  EmptyLines,
  InfoField,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { formatQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortDate, formatShortTime } from "@/src/utils/formatDate";
import { CORTE_MANGA_ORDER_STATUS_CONFIG } from "../constants/corteMangaOrderStatus";
import type {
  CorteMangaOrder,
  CorteMangaOrderLine,
} from "../interfaces/corte-manga-order.interface";
import { workOrderGarmentLabel } from "@/src/utils/workOrderProductLabel";

const LineasTable = ({ items }: { items: CorteMangaOrderLine[] }) => {
  if (items.length === 0) {
    return <EmptyLines>Esta orden no tiene artículos registrados.</EmptyLines>;
  }

  return (
    <LineItemsTable
      head={
        <>
          <th className="px-3 py-2 font-medium">Producto</th>
          <th className="px-3 py-2 font-medium">Talla</th>
          <th className="px-3 py-2 font-medium">Color</th>
          <th className="px-3 py-2 font-medium text-right">Cantidad</th>
        </>
      }
    >
      {items.map((linea) => {
        return (
          <tr
            key={linea.id}
            className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
          >
            <td
              className="px-3 py-2 text-slate-700 dark:text-slate-200 max-w-40 truncate"
              title={workOrderGarmentLabel(linea)}
            >
              {workOrderGarmentLabel(linea)}
            </td>
            <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
              {textOrDash(linea.talla_nombre)}
            </td>
            <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300">
              {textOrDash(linea.color_nombre)}
            </td>
            <td className="px-3 py-2 whitespace-nowrap text-right tabular-nums font-semibold text-slate-800 dark:text-white">
              {formatQuantityValue(linea.cantidad)}
            </td>
          </tr>
        );
      })}
    </LineItemsTable>
  );
};

/**
 * Cuerpo del detalle de OCM, para el diálogo por id
 * (`CorteMangaOrderDetailByIdDialog`), que solo intercambia el contenido sin
 * remontar el modal. El diálogo que recibía la fila de la lista completa ya no
 * existe (EC-1047): el 409 del alta abre el detalle por id.
 */
export function CorteMangaOrderDetailContent({
  order,
}: {
  order: CorteMangaOrder;
}) {
  return (
        <div className="space-y-5">
          {/* Quién, cuándo y por qué se canceló (nucleo-erp#1355, EC-948). */}
          {isWorkOrderTerminal(order.estatus_corte) && (
            <CancellationInfo
              title="Orden cancelada"
              motivo={order.motivo_cancelacion}
              fecha={order.fecha_cancelacion}
              canceladoPor={order.cancelado_por_nombre}
            />
          )}
          {/* Resumen */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5 text-xs">
            {/* SOLO LECTURA a propósito: el diálogo es una composición aparte
                de la página de detalle, que es donde se edita el estatus
                (`CorteMangaOrderPageContent`). Reutiliza la misma config de 7
                valores del listado. */}
            <InfoField label="Estatus">
              <StatusBadge
                status={String(order.estatus_corte)}
                config={CORTE_MANGA_ORDER_STATUS_CONFIG}
              />
            </InfoField>
            <InfoField label="Pedido">{textOrDash(order.pedido_folio)}</InfoField>
            {/* `usuario_nombre` viene ya resuelto por el serializer
                (`get_full_name()` o el email). Llega `null` solo en las filas
                históricas de la generación automática desde ventas, que no
                asignaba usuario. */}
            <InfoField label="Operador">{textOrDash(order.usuario_nombre)}</InfoField>
            {/* `empresa_nombre`/`sucursal_nombre` están DESPLEGADOS para OCM y
                el esquema los declara `string` requerido sobre FKs no nulables,
                así que —a diferencia de reflejante— aquí no hay hueco temporal
                que cubrir. Se usa `textOrDash` igual, por la misma convención
                de la rejilla, no por desconfianza del contrato. */}
            <InfoField label="Empresa">{textOrDash(order.empresa_nombre)}</InfoField>
            <InfoField label="Sucursal">{textOrDash(order.sucursal_nombre)}</InfoField>
            <InfoField label="Inicio">
              <span className="tabular-nums">
                {formatShortDate(order.fecha_inicio)} · {formatShortTime(order.fecha_inicio)}
              </span>
            </InfoField>
            {/* `fecha_fin` la sella el backend al completar la orden y llega
                `null` mientras no lo esté: `formatShortDate`/`formatShortTime`
                ya resuelven `null` al guion largo del proyecto. */}
            <InfoField label="Fin">
              <span className="tabular-nums">
                {formatShortDate(order.fecha_fin)} · {formatShortTime(order.fecha_fin)}
              </span>
            </InfoField>
            <InfoField label="Observaciones" className="col-span-2 sm:col-span-4">
              {textOrDash(order.observaciones)}
            </InfoField>
          </div>

          {/* Artículos */}
          <div>
            <SectionTitle>Artículos de la orden</SectionTitle>
            <LineasTable items={order.detalles} />
          </div>
        </div>
  );
}
