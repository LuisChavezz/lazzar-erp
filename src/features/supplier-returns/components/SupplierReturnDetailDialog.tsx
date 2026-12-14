"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { MainDialog } from "@/src/components/MainDialog";
import { Button } from "@/src/components/Button";
import { BanIcon, PackageXIcon } from "@/src/components/Icons";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { StatusBadge } from "@/src/components/StatusBadge";
import { CancellationInfo } from "@/src/components/CancellationInfo";
import {
  EmptyLines,
  InfoField,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortDateTime } from "@/src/utils/formatDate";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { isForbiddenError } from "@/src/utils/drfWriteErrors";
import { hasPermission } from "@/src/utils/permissions";
import { canAccessRoute } from "@/src/utils/routeAccess";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import { WmsCancelDialog } from "@/src/features/wms-cancellations/components/WmsCancelDialog";
import { useSupplierReturnDetail } from "../hooks/useSupplierReturnDetail";
import { usePurchaseAmountsVisibility } from "@/src/features/purchase-orders/hooks/usePurchaseAmountsVisibility";
import { showsSupplierReturnTotal, supplierReturnAmountText } from "../utils/supplierReturnAmounts";
import {
  SUPPLIER_RETURN_STATUS_CONFIG,
  SUPPLIER_RETURN_WRITE_PERMISSION,
} from "../constants/supplierReturns";
import { supplierReturnCancelDialogContent } from "../utils/supplierReturnActions";
import { SupplierReturnPdfButton } from "./SupplierReturnPdfButton";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";

/** El 404 del detalle y el respaldo de un 403 sin motivo legible del backend. */
const SUPPLIER_RETURN_NO_ACCESS_MESSAGE = "No tienes acceso a esta devolución o ya no existe.";

interface SupplierReturnDetailDialogProps {
  /** Id de la devolución; `null` mantiene la consulta apagada. */
  returnId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Detalle de una devolución a proveedor (EC-951), por id: lo abren el listado y
 * la bitácora (`devolucion_proveedor`). Lee `GET .../{id}/` aunque el listado
 * tenga la misma forma, porque la bitácora solo tiene el id.
 *
 * "Cancelar devolución" va en el encabezado, con `C-WMS-RECEPCIONES` y solo si
 * está aplicada; el diálogo de motivo se monta con el permiso, aparte del
 * botón, para que cierre con su animación cuando el botón desaparece.
 * "Descargar PDF" (EC-976) lo ve cualquiera que lea el detalle. Los importes son
 * MXN, aquí y en el PDF: el backend valúa al costo MXN del renglón de la OC.
 * SKU, color y talla solo se muestran si algún renglón trae el dato, como en el
 * PDF (la materia prima no tiene variante).
 *
 * Importes (EC-1087): solo con permiso de importes de compras
 * (`usePurchaseAmountsVisibility`) y si la respuesta los trae. Sin ellos, el
 * bloque del total no sale y las celdas de costo e importe dicen "—"; el PDF
 * tampoco los imprime.
 */
export function SupplierReturnDetailDialog({ returnId, open, onOpenChange }: SupplierReturnDetailDialogProps) {
  const id = returnId ?? 0;
  const { data, isLoading, isFetching, isInitialError, isNotFound, definitiveError, error, refetch } =
    useSupplierReturnDetail(id);
  const { data: session } = useSession();
  const canWrite = hasPermission(SUPPLIER_RETURN_WRITE_PERMISSION, session?.user);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const { canSeeAmounts, isResolved: amountsResolved } = usePurchaseAmountsVisibility();

  const headerAction =
    data && !isNotFound ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <SupplierReturnPdfButton
          supplierReturn={data}
          showAmounts={canSeeAmounts}
          amountsResolved={amountsResolved}
        />
        {canWrite && data.estatus === "aplicada" && (
          <Button
            variant="secondary"
            onClick={() => setIsCancelOpen(true)}
            className="px-3! py-1.5! text-xs! text-rose-600! dark:text-rose-400!"
          >
            <BanIcon className="w-4 h-4" aria-hidden="true" />
            Cancelar
          </Button>
        )}
        {canWrite && (
          <WmsCancelDialog
            content={supplierReturnCancelDialogContent(data)}
            open={isCancelOpen}
            onOpenChange={setIsCancelOpen}
          />
        )}
      </div>
    ) : null;

  const ocHref = data?.orden_compra ? purchaseOrderDetailHref(data.orden_compra) : null;
  const lines = data?.detalles ?? [];
  const showSku = lines.some((line) => line.producto_variante_sku?.trim());
  const showColor = lines.some((line) => line.producto_variante_color?.trim());
  const showTalla = lines.some((line) => line.producto_variante_talla?.trim());

  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="760px"
      showCloseButton={true}
      headerAction={headerAction}
      title={
        <div className={`flex items-center gap-2.5 ${headerAction ? "" : "pr-8"}`}>
          <PackageXIcon className="w-5 h-5 text-sky-500 shrink-0" aria-hidden="true" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              Devolución a proveedor
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {data ? data.folio || `#${data.id}` : isInitialError || isNotFound ? "Error al cargar" : "Cargando…"}
            </p>
          </div>
        </div>
      }
    >
      {/* Sin datos ni error, no solo con `isLoading`: una carga sin conexión
          queda en pausa (pendiente, sin pedir) y el cuerpo quedaría vacío. */}
      {id > 0 && !data && !isInitialError && !isNotFound && (
        <Loader title="Cargando la devolución..." className="py-16" />
      )}

      {/* 403/404 (definitivos en `useSupplierReturnDetail`): sin cuerpo ni
          acciones. El 403 (sin `R-WMS-RECEPCIONES`) dice el motivo del backend
          o, sin uno legible, el mismo aviso de acceso. */}
      {isNotFound && (
        <ErrorState
          title="Error al cargar la devolución"
          message={
            isForbiddenError(definitiveError)
              ? detailLoadErrorMessage(definitiveError, {
                  subject: "la devolución",
                  forbiddenFallback: SUPPLIER_RETURN_NO_ACCESS_MESSAGE,
                })
              : SUPPLIER_RETURN_NO_ACCESS_MESSAGE
          }
        />
      )}
      {isInitialError && (
        <div className="space-y-3">
          <ErrorState
            title="Error al cargar la devolución"
            message={detailLoadErrorMessage(error, {
              subject: "la devolución",
              forbiddenFallback: SUPPLIER_RETURN_NO_ACCESS_MESSAGE,
            })}
          />
          {/* Con el mismo criterio que el `retry` de la consulta: un 4xx
              (salvo 408 y 429) daría la misma respuesta. */}
          {isRetryableLoadError(error) && (
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
                Reintentar
              </Button>
            </div>
          )}
        </div>
      )}

      {!isLoading && data && (
        <div className="space-y-5">
          {data.estatus === "cancelada" && (
            <CancellationInfo
              title="Devolución cancelada"
              motivo={data.motivo_cancelacion}
              fecha={data.fecha_cancelacion}
              canceladoPor={data.cancelado_por_nombre}
            />
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5 text-xs">
            <InfoField label="Estatus">
              <StatusBadge status={data.estatus} config={SUPPLIER_RETURN_STATUS_CONFIG} />
            </InfoField>
            <InfoField label="Fecha">
              <span className="tabular-nums">{formatShortDateTime(data.fecha)}</span>
            </InfoField>
            <InfoField label="Registró">{textOrDash(data.usuario_nombre)}</InfoField>
            <InfoField label="Proveedor">{textOrDash(data.proveedor_nombre)}</InfoField>
            <InfoField label="Recepción">
              <span className="font-mono">{textOrDash(data.recepcion_folio)}</span>
            </InfoField>
            <InfoField label="Orden de compra">
              {ocHref && data.orden_compra_folio && canAccessRoute(ocHref, session?.user) ? (
                <Link
                  href={ocHref}
                  title="Ver orden de compra"
                  className={`font-mono ${ACTIONABLE_TEXT_CLASS}`}
                >
                  {data.orden_compra_folio}
                </Link>
              ) : (
                <span className="font-mono">{textOrDash(data.orden_compra_folio)}</span>
              )}
            </InfoField>
            <InfoField label="Almacén">{textOrDash(data.almacen_nombre)}</InfoField>
            <InfoField label="Sucursal">{textOrDash(data.sucursal_nombre)}</InfoField>
            {showsSupplierReturnTotal(canSeeAmounts, data) && (
              <InfoField label="Total (MXN)">
                <span className="tabular-nums font-semibold">{supplierReturnAmountText(canSeeAmounts, data.total)}</span>
              </InfoField>
            )}
            <InfoField label="Motivo" className="col-span-2">
              <span className="whitespace-pre-line wrap-break-word">{textOrDash(data.motivo)}</span>
            </InfoField>
          </div>

          <div>
            <SectionTitle>Renglones devueltos</SectionTitle>
            {data.detalles.length === 0 ? (
              <EmptyLines>Esta devolución no tiene renglones.</EmptyLines>
            ) : (
              <LineItemsTable
                head={
                  <>
                    {showSku && <th className="px-3 py-2 font-medium">SKU</th>}
                    <th className="px-3 py-2 font-medium">Producto</th>
                    {showColor && <th className="px-3 py-2 font-medium">Color</th>}
                    {showTalla && <th className="px-3 py-2 font-medium">Talla</th>}
                    <th className="px-3 py-2 font-medium text-right">Cantidad</th>
                    <th className="px-3 py-2 font-medium text-right">Costo unitario</th>
                    <th className="px-3 py-2 font-medium text-right">Importe</th>
                  </>
                }
              >
                {data.detalles.map((line) => (
                  <tr key={line.id}>
                    {showSku && (
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">
                        {textOrDash(line.producto_variante_sku)}
                      </td>
                    )}
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-200">{textOrDash(line.producto_nombre)}</td>
                    {showColor && (
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {textOrDash(line.producto_variante_color)}
                      </td>
                    )}
                    {showTalla && (
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {textOrDash(line.producto_variante_talla)}
                      </td>
                    )}
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">
                      {formatExactQuantityValue(line.cantidad)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {supplierReturnAmountText(canSeeAmounts, line.costo_unitario)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {supplierReturnAmountText(canSeeAmounts, line.importe)}
                    </td>
                  </tr>
                ))}
              </LineItemsTable>
            )}
          </div>
        </div>
      )}
    </MainDialog>
  );
}
