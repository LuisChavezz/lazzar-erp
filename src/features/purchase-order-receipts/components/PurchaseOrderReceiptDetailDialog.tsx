"use client";

import { PackageCheckIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { Button } from "@/src/components/Button";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { useReceiptDetail } from "@/src/features/receipts/hooks/useReceiptDetail";
import { ReceiptDetailShell } from "@/src/features/receipts/components/ReceiptDetailShell";
import { ReceiptHeaderActions } from "@/src/features/receipts/components/ReceiptHeaderActions";
import { formatLocalDate } from "@/src/utils/formatDate";

interface PurchaseOrderReceiptDetailDialogProps {
  /** ID de la recepción a consultar. `null` mantiene la consulta deshabilitada. */
  receiptId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function PurchaseOrderReceiptDetailDialog({
  receiptId,
  open,
  onOpenChange,
}: PurchaseOrderReceiptDetailDialogProps) {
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

  // Defensa en profundidad: esta vista depende de que el listado ya filtró por
  // `tipo_origen=OC` server-side. Estructuralmente no debería llegar aquí una
  // recepción OP, pero si ocurriera preferimos registrarlo en vez de renderizar
  // en silencio datos con la sección Remisión/Factura mal etiquetada.
  if (receipt && receipt.tipo_origen !== "OC") {
    console.error(
      `PurchaseOrderReceiptDetailDialog recibió una recepción no-OC (id: ${receipt.id}, tipo_origen: ${receipt.tipo_origen})`
    );
  }

  // Encabezado compuesto explícitamente para el contexto Compras/OC. Se omite a
  // propósito `tipo_origen` (esta vista siempre es OC, mostrarlo sería redundante)
  // y `Estatus` (el shell lo pinta como badge a partir de `estatus_label`).
  const headerFields = receipt
    ? [
        { label: "Proveedor", value: receipt.proveedor_nombre ?? "—" },
        { label: "Almacén", value: receipt.almacen_nombre },
        { label: "Fecha de recepción", value: formatLocalDate(receipt.fecha_recepcion) },
        { label: "Sucursal", value: receipt.sucursal_nombre },
      ]
    : [];

  // "Descargar PDF" (EC-856) y, si `puede_cancelar`, "Cancelar" (EC-925) junto
  // al título, una vez cargada la recepción.
  const pdfAction = receipt && !isError ? <ReceiptHeaderActions receipt={receipt} /> : null;

  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="680px"
      showCloseButton={true}
      headerAction={pdfAction}
      title={
        // Con acción, el encabezado de `MainDialog` ya reserva el espacio de la X.
        <div className={`flex items-center gap-2.5 ${pdfAction ? "" : "pr-8"}`}>
          <span className="grid place-items-center w-9 h-9 rounded-xl bg-sky-100 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 shrink-0">
            <PackageCheckIcon className="w-5 h-5" />
          </span>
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
          showRemisionFactura
        />
      )}
    </MainDialog>
  );
}
