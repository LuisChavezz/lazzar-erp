"use client";

import { useEffect, useId, useRef } from "react";
import { FolioLink } from "@/src/components/FolioLink";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { CheckCircleIcon, CloseIcon } from "@/src/components/Icons";
import { StatusBadge } from "@/src/components/StatusBadge";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import { purchaseOrderStatusEntry } from "@/src/features/purchase-orders/constants/purchaseOrderStatus";
import { purchaseOrderQueryOptions } from "@/src/features/purchase-orders/hooks/usePurchaseOrder";
import { tipoCompraLabel } from "@/src/features/purchase-orders/constants/purchaseOrderTipoCompra";
import type { PurchaseOrder } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import { severalOrdersCreatedTitle } from "../utils/createdOrders";

interface CreatedOrdersNoticeProps {
  orders: PurchaseOrder[];
  onDismiss: () => void;
}

/**
 * Las OC que creó un lote mixto de Necesidades (EC-1163), cada una con su tipo y
 * su estatus vigente (`CreatedOrderRow`). Se queda en pantalla hasta que el usuario
 * lo cierra. Cada OC se abre en OTRA pestaña para no perder el acceso a la otra;
 * sin `R-COMPRAS-OC` es texto (`FolioLink`).
 *
 * Al aparecer toma el foco: el botón que creó las OC desaparece con la
 * selección y el aviso queda arriba, quizá fuera de la vista. Va dentro de la
 * región `role="status"` de la vista, que lo anuncia.
 */
export function CreatedOrdersNotice({ orders, onDismiss }: CreatedOrdersNoticeProps) {
  const titleId = useId();
  const { isPending, canOpen } = useRouteAccess();
  const canRead = canOpen(purchaseOrderDetailHref(orders[0].id));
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
          {orders.map((order) => (
            <CreatedOrderRow key={order.id} created={order} canRead={canRead} />
          ))}
        </ul>
        {!isPending && !canRead && (
          <p className="mt-2 text-xs text-emerald-800 dark:text-emerald-300">
            El estatus es el que tenían al mostrarse este aviso.
          </p>
        )}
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

/**
 * Una OC del aviso, al día: se lee su detalle al aparecer y cada vez que la
 * pestaña recupera el foco, porque el usuario la trabaja en otra (le pone
 * precio, la confirma y entonces recibe su folio). Solo con acceso a la OC.
 *
 * `created` (la respuesta del alta) es solo lo que se PINTA hasta la primera
 * lectura: nunca entra a la caché `["purchase-orders", id]`, que es la del
 * detalle, porque no trae `piezas_recibidas` y de ella depende "Cerrar saldo".
 * Una lectura fallida conserva lo último, sin toast; un 404 la da por no
 * disponible.
 */
function CreatedOrderRow({ created, canRead }: { created: PurchaseOrder; canRead: boolean }) {
  const { data, isDefinitiveError: isGone } = useGuardedQuery(
    {
      ...purchaseOrderQueryOptions(created.id),
      enabled: canRead,
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
    { toastId: "created-order-refetch-error", silent: true, isDefinitiveError: isNotFoundError },
  );
  const order = data ?? created;
  const label = order.folio ?? `#${order.id}`;

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-200">
      {isGone ? (
        <span className="font-mono font-semibold">{label}</span>
      ) : (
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
      )}
      <span>{tipoCompraLabel(order.tipo_compra, order.tipo_compra_label)}</span>
      {isGone ? (
        <span>Ya no está disponible</span>
      ) : (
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
      )}
    </li>
  );
}
