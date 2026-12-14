"use client";

import { useState } from "react";
import { ChevronRightIcon, TraspasosIcon, WarehouseIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { Button } from "@/src/components/Button";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { isForbiddenError } from "@/src/utils/drfWriteErrors";
import { StatusBadge } from "@/src/components/StatusBadge";
import {
  EmptyLines,
  InfoField,
  LineItemsTable,
  SectionTitle,
} from "@/src/components/DetailDialogPrimitives";
import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortDate, formatShortTime } from "@/src/utils/formatDate";
import { TRANSFER_STATUS_CONFIG } from "../constants/transferStatus";
import { useTransferenciaDetail } from "../hooks/useTransferenciaDetail";
import type { TransferenciaDetalleLine } from "../interfaces/stock-transfer.interface";
import { StockTransferPdfButton } from "./StockTransferPdfButton";
import { CancellationInfo } from "@/src/components/CancellationInfo";
import { WmsCancelHeaderActions } from "@/src/features/wms-cancellations/components/WmsCancelHeaderActions";
import { isTransferRevertible, transferRevertDialogContent } from "../utils/transferRevertAction";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";

/** El 404 del detalle y el respaldo de un 403 sin motivo legible del backend. */
const TRANSFER_NO_ACCESS_MESSAGE = "No tienes acceso a este traspaso o ya no existe.";

/** Nombre del producto/variante trasladado en una línea. Solo uno de los dos
 *  pares viaja no-nulo por línea, nunca ambos. */
function lineaProductoNombre(linea: TransferenciaDetalleLine): string {
  return linea.producto_variante_nombre ?? linea.producto_nombre ?? "—";
}

const LineasTable = ({ items }: { items: TransferenciaDetalleLine[] }) => {
  if (items.length === 0) {
    return <EmptyLines>Este traspaso no tiene líneas registradas.</EmptyLines>;
  }

  return (
    <LineItemsTable
      head={
        <>
          <th className="px-3 py-2 font-medium">Producto / Variante</th>
          <th className="px-3 py-2 font-medium text-right">Cantidad</th>
          <th className="px-3 py-2 font-medium">Ubicación origen</th>
          <th className="px-3 py-2 font-medium">Ubicación destino</th>
        </>
      }
    >
      {items.map((linea) => (
        <tr key={linea.id} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
          <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
            {lineaProductoNombre(linea)}
          </td>
          <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
            {formatExactQuantityValue(linea.cantidad)}
          </td>
          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
            {linea.ubicacion_origen_nombre ?? "—"}
          </td>
          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
            {linea.ubicacion_destino_nombre ?? "—"}
          </td>
        </tr>
      ))}
    </LineItemsTable>
  );
};

interface StockTransferDetailDialogProps {
  /** ID del traspaso a consultar. `0` mantiene la consulta deshabilitada. */
  transferId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Folio de la TR enlazada, o su `#id` mientras el backend no manda el folio. */
const linkedFolio = (folio: string | null | undefined, id: number) => folio?.trim() || `#${id}`;

/** Botón al detalle de la otra TR del par original ↔ reversa (mismo estilo que un folio de tabla). */
function LinkedTransferButton({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`font-mono ${ACTIONABLE_TEXT_CLASS}`}
      title="Ver detalle"
    >
      {label}
    </button>
  );
}

export function StockTransferDetailDialog({
  transferId,
  open,
  onOpenChange,
}: StockTransferDetailDialogProps) {
  const { data, isLoading, isFetching, isInitialError, isNotFound, definitiveError, error, refetch } =
    useTransferenciaDetail(transferId);
  // La otra TR del par original ↔ reversa (EC-945), abierta encima de esta. El
  // id se guarda al abrir: el detalle se relee y no debe saltar a otra TR.
  const [linkedId, setLinkedId] = useState(0);
  const [isLinkedOpen, setIsLinkedOpen] = useState(false);
  const openLinked = (id: number) => {
    setLinkedId(id);
    setIsLinkedOpen(true);
  };

  // "Descargar PDF" (EC-858) y, con `WMS-CANCELAR`, "Revertir" (EC-945) junto
  // al título, una vez cargado el traspaso. Un 404 definitivo no conserva
  // datos, así que tampoco ofrece los botones.
  const pdfAction =
    data && !isNotFound ? (
      <WmsCancelHeaderActions
        available={isTransferRevertible(data)}
        buttonLabel="Revertir"
        content={transferRevertDialogContent(data)}
      >
        <StockTransferPdfButton transfer={data} />
      </WmsCancelHeaderActions>
    ) : null;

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
          <TraspasosIcon className="w-5 h-5 text-sky-500 shrink-0" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              Detalle de Traspaso
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {data
                ? data.folio
                : isInitialError || isNotFound
                  ? "Error al cargar"
                  : "Cargando…"}
            </p>
          </div>
        </div>
      }
    >
      {/* ── Estado: cargando ──────────────────────────────────────────────── */}
      {/* Sin datos ni error, no solo con `isLoading`: una carga sin conexión
          queda en pausa (pendiente, sin pedir) y el cuerpo quedaría vacío. */}
      {transferId > 0 && !data && !isInitialError && !isNotFound && (
        <Loader title="Cargando detalle del traspaso..." className="py-16" />
      )}

      {/* ── Estado: error ─────────────────────────────────────────────────── */}
      {/* 403/404 (definitivos en `useTransferenciaDetail`): sin cuerpo ni
          acciones. El 404 es de otra sucursal o ya no existe; el 403 (sin los
          códigos de lectura del detalle) dice el motivo del backend o, sin uno
          legible, el mismo aviso de acceso. Se abre también desde el detalle
          de un picking, cuyo usuario puede no ver la TR. */}
      {isNotFound && (
        <ErrorState
          title="Error al cargar el detalle del traspaso"
          message={
            isForbiddenError(definitiveError)
              ? detailLoadErrorMessage(definitiveError, {
                  subject: "el traspaso",
                  forbiddenFallback: TRANSFER_NO_ACCESS_MESSAGE,
                })
              : TRANSFER_NO_ACCESS_MESSAGE
          }
        />
      )}
      {isInitialError && (
        <div className="space-y-3">
          <ErrorState
            title="Error al cargar el detalle del traspaso"
            message={detailLoadErrorMessage(error, {
              subject: "el traspaso",
              forbiddenFallback: TRANSFER_NO_ACCESS_MESSAGE,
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
      {!isLoading && data && (
        <div className="space-y-5">
          {/* Solo `CANCELADA` trae motivo, fecha y quién (#1348): una TR
              `FALLIDA` no pasó por `revertir/`. */}
          {data.status === "CANCELADA" && (
            <CancellationInfo
              title={data.reversa ? "Traspaso revertido" : "Traspaso cancelado"}
              motivo={data.motivo_cancelacion}
              fecha={data.fecha_cancelacion}
              canceladoPor={data.cancelado_por_nombre}
            />
          )}

          {/* Resumen */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5 text-xs">
            <InfoField label="Estatus">
              <StatusBadge status={data.status} config={TRANSFER_STATUS_CONFIG} />
            </InfoField>
            <InfoField label="Fecha">
              <span className="tabular-nums">
                {formatShortDate(data.fecha_creacion)} · {formatShortTime(data.fecha_creacion)}
              </span>
            </InfoField>
            <InfoField label="Usuario">{data.usuario_nombre}</InfoField>
            {/* Original ↔ reversa (`revertir/`): la reversa trae `reversa_de`
                (#1348) y la original `reversa` (EC-949); sus folios, EC-949. */}
            {data.reversa_de ? (
              <InfoField label="Reversa de">
                <LinkedTransferButton
                  label={linkedFolio(data.reversa_de_folio, data.reversa_de)}
                  onOpen={() => data.reversa_de && openLinked(data.reversa_de)}
                />
              </InfoField>
            ) : null}
            {data.reversa ? (
              <InfoField label="Revertida por">
                <LinkedTransferButton
                  label={linkedFolio(data.reversa_folio, data.reversa)}
                  onOpen={() => data.reversa && openLinked(data.reversa)}
                />
              </InfoField>
            ) : null}
            {data.observaciones && (
              <InfoField label="Observaciones" className="col-span-2 sm:col-span-3">
                {data.observaciones}
              </InfoField>
            )}
          </div>

          {/* Almacenes */}
          <div>
            <SectionTitle>Almacenes</SectionTitle>
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl border border-slate-100 dark:border-white/10">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <WarehouseIcon className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {data.almacen_origen_nombre}
                </span>
              </div>
              <ChevronRightIcon className="w-4 h-4 text-sky-500 shrink-0" aria-hidden="true" />
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <WarehouseIcon className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {data.almacen_destino_nombre}
                </span>
              </div>
            </div>
          </div>

          {/* Líneas */}
          <div>
            <SectionTitle>Líneas del traspaso</SectionTitle>
            <LineasTable items={data.transferencia_detalle} />
          </div>
        </div>
      )}

      {linkedId > 0 && (
        <StockTransferDetailDialog transferId={linkedId} open={isLinkedOpen} onOpenChange={setIsLinkedOpen} />
      )}
    </MainDialog>
  );
}
