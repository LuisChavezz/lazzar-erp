"use client";

import { PackageCheckIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { salidaMaquilaSupplierLabel } from "@/src/features/maquila-outputs/constants/salidaMaquilaOrigen";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { Button } from "@/src/components/Button";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { useReceiptDetail } from "@/src/features/receipts/hooks/useReceiptDetail";
import { ReceiptDetailShell } from "@/src/features/receipts/components/ReceiptDetailShell";
import { ReceiptHeaderActions } from "@/src/features/receipts/components/ReceiptHeaderActions";
import { formatLocalDate } from "@/src/utils/formatDate";
import { receiptTipoOrigenLabel } from "../constants/receiptOrigin";
import { receiptSalidaMaquilaRef } from "../utils/receiptPdf";

interface ReceiptDetailDialogProps {
  /** ID de la recepción a consultar. `null` mantiene la consulta deshabilitada. */
  receiptId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ReceiptDetailDialog({
  receiptId,
  open,
  onOpenChange,
}: ReceiptDetailDialogProps) {
  const {
    data: receipt,
    isLoading,
    isFetching,
    isInitialError: isError,
    isNotFound,
    error,
    refetch,
  } = useReceiptDetail(receiptId, open);
  const hasId = receiptId !== null && receiptId > 0;

  // Vista WMS: mezcla recepciones de ambos orígenes, por lo que el encabezado
  // INCLUYE `tipo_origen` y adapta qué campos se muestran. Toda la lógica
  // condicional por origen vive aquí; `ReceiptDetailShell` permanece genérico.
  const salidaMaquila = receipt ? receiptSalidaMaquilaRef(receipt) : null;
  const headerFields = receipt
    ? [
        {
          label: "Tipo de origen",
          value: receiptTipoOrigenLabel(receipt.tipo_origen),
        },
        // SM con que regresó y su OP/OB/OR: "SM-00005 · OB-00012" (EC-919).
        ...(salidaMaquila ? [{ label: "Salida a maquila", value: salidaMaquila }] : []),
        { label: "Almacén", value: receipt.almacen_nombre },
        { label: "Fecha de recepción", value: formatLocalDate(receipt.fecha_recepcion) },
        { label: "Sucursal", value: receipt.sucursal_nombre },
        // El proveedor solo es significativo en recepciones de origen OC, y en
        // las de SM, donde es quien la recibió (EC-912).
        ...(receipt.tipo_origen === "OC" || receipt.tipo_origen === "SM"
          ? [
              {
                label:
                  receipt.tipo_origen === "SM"
                    ? salidaMaquilaSupplierLabel(receipt.salida_maquila_origen ?? null)
                    : "Proveedor",
                value: receipt.proveedor_nombre ?? "—",
              },
            ]
          : []),
      ]
    : [];

  // "Descargar PDF" (EC-856) y, si `puede_cancelar`, "Cancelar" (EC-925) junto
  // al título, una vez cargada la recepción.
  const pdfAction = receipt && !isError ? <ReceiptHeaderActions receipt={receipt} /> : null;

  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="760px"
      showCloseButton={true}
      headerAction={pdfAction}
      title={
        // Con acción, el encabezado de `MainDialog` ya reserva el espacio de la X.
        <div className={`flex items-center gap-2.5 ${pdfAction ? "" : "pr-8"}`}>
          <PackageCheckIcon className="w-5 h-5 text-sky-500 shrink-0" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              Detalle de Recepción
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {receipt ? receipt.folio : isError || isNotFound ? "Error al cargar" : "Cargando…"}
            </p>
          </div>
        </div>
      }
    >
      {/* ── Estado: cargando ──────────────────────────────────────────────── */}
      {/* Sin datos ni error, no solo con `isLoading`: una carga sin conexión
          queda en pausa (pendiente, sin pedir) y el cuerpo quedaría vacío. */}
      {hasId && !receipt && !isError && !isNotFound && (
        <Loader title="Cargando detalle de la recepción..." className="py-16" />
      )}

      {/* ── Estado: no disponible (404 definitivo: dada de baja o de otra empresa) ── */}
      {isNotFound && (
        <ErrorState
          title="Recepción no disponible"
          message="La recepción no existe o no tienes acceso a ella."
        />
      )}

      {/* ── Estado: error ─────────────────────────────────────────────────── */}
      {isError && (
        <div className="space-y-3">
          <ErrorState
            title="Error al cargar el detalle de la recepción"
            message={detailLoadErrorMessage(error, {
              subject: "la recepción",
              forbiddenFallback: "No tienes permiso para ver esta recepción.",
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

      {/* ── Estado: datos cargados ────────────────────────────────────────── */}
      {!isLoading && !isError && receipt && (
        <ReceiptDetailShell
          receipt={receipt}
          headerFields={headerFields}
          showRemisionFactura={Boolean(receipt.remision || receipt.factura_referencia)}
        />
      )}
    </MainDialog>
  );
}
