"use client";

import { useEffect, useId, useRef } from "react";
import { FolioLink } from "@/src/components/FolioLink";
import { CheckCircleIcon, CloseIcon } from "@/src/components/Icons";
import { StatusBadge } from "@/src/components/StatusBadge";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import { purchaseOrderStatusEntry } from "@/src/features/purchase-orders/constants/purchaseOrderStatus";
import { tipoCompraLabel } from "@/src/features/purchase-orders/constants/purchaseOrderTipoCompra";
import type { PurchaseOrder } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import { severalOrdersCreatedTitle } from "../utils/createdOrders";

interface CreatedOrdersNoticeProps {
  orders: PurchaseOrder[];
  onDismiss: () => void;
}

/**
 * Las OC que creó un lote mixto de Necesidades (EC-1163), cada una con su tipo y
 * el estatus que respondió el backend. Se queda en pantalla hasta que el usuario
 * la cierra. Cada OC se abre en OTRA pestaña para no perder el acceso a la otra;
 * sin `R-COMPRAS-OC` es texto (`FolioLink`).
 *
 * Al aparecer toma el foco: el botón que creó las OC desaparece con la
 * selección y el aviso queda arriba, quizá fuera de la vista. Va dentro de la
 * región `role="status"` de la vista, que lo anuncia.
 */
export function CreatedOrdersNotice({ orders, onDismiss }: CreatedOrdersNoticeProps) {
  const titleId = useId();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={titleId}
      className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
    >
      <CheckCircleIcon
        className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400"
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1 text-sm">
        <p id={titleId} className="font-semibold text-emerald-900 dark:text-emerald-200">
          {severalOrdersCreatedTitle(orders.length)}
        </p>
        <p className="text-emerald-800 dark:text-emerald-300">
          La materia prima y el producto terminado se compran en órdenes separadas.
        </p>
        <ul className="mt-2 space-y-1.5">
          {orders.map((order) => {
            const label = order.folio ?? `#${order.id}`;
            return (
              <li
                key={order.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-200"
              >
                <FolioLink
                  href={purchaseOrderDetailHref(order.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Ver detalle"
                  aria-label={`${label}, abrir en otra pestaña`}
                  className="font-mono font-semibold"
                >
                  {label}
                </FolioLink>
                <span>{tipoCompraLabel(order.tipo_compra, order.tipo_compra_label)}</span>
                <StatusBadge
                  status={String(order.estatus)}
                  config={{
                    [String(order.estatus)]: purchaseOrderStatusEntry(
                      order.estatus,
                      order.estatus_label,
                      order.saldo_cerrado,
                    ),
                  }}
                />
              </li>
            );
          })}
        </ul>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Cerrar aviso"
        className="shrink-0 rounded-lg p-2 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
      >
        <CloseIcon className="w-4 h-4" aria-hidden="true" />
      </button>
    </section>
  );
}
