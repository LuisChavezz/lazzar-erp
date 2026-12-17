"use client";

import { ActivityTimeline, ActivityTimelineItem } from "@/src/components/ActivityTimeline";
import { Button } from "@/src/components/Button";
import { SectionTitle } from "@/src/components/DetailDialogPrimitives";
import { ErrorState } from "@/src/components/ErrorState";
import { ErrorIcon, InfoIcon, MapPinIcon, RefreshIcon } from "@/src/components/Icons";
import { Loader } from "@/src/components/Loader";
import { StatusBadge } from "@/src/components/StatusBadge";
import { useMinuteNow } from "@/src/hooks/useMinuteNow";
import { isRetryableLoadError } from "@/src/utils/detailLoadError";
import { formatRelativeTime } from "@/src/utils/formatRelativeTime";
import { useShipmentTracking } from "../hooks/useShipmentTracking";
import type { ShipmentTrackingGuia } from "../interfaces/shipment-tracking.interface";
import {
  formatTrackingDate,
  shipmentTrackingErrorMessage,
  trackingGuiaBoxesLabel,
  trackingStatusBadgeConfig,
  trackingStatusOnlyEvent,
} from "../utils/shipmentTracking";

interface ShipmentTrackingSectionProps {
  shipmentId: number;
  /** El diálogo está abierto: la consulta se apaga al cerrarlo. */
  open: boolean;
}

/**
 * Rastreo DHL del envío (EC-1125). Solo se monta si el envío se rastrea
 * (`canTrackShipment`). Su consulta es aparte de la del detalle y tiene sus
 * propios estados de carga y error. Solo informativo: no toca la entrega.
 */
export function ShipmentTrackingSection({ shipmentId, open }: ShipmentTrackingSectionProps) {
  const { tracking, isFetching, isInitialError, error, refetchErrorMessage, coolingDown, refetch } =
    useShipmentTracking(shipmentId, open);
  // El enfriamiento lo arranca cada petición (también la de abrir el diálogo).
  const refreshDisabled = isFetching || coolingDown;

  const refresh = () => {
    if (refreshDisabled) return;
    void refetch();
  };

  return (
    <section aria-label="Rastreo DHL" aria-busy={isFetching || undefined}>
      <div className="flex items-start justify-between gap-3">
        <SectionTitle>Rastreo DHL</SectionTitle>
        {tracking && (
          <Button
            type="button"
            variant="secondary"
            onClick={refresh}
            disabled={refreshDisabled}
            className="px-3! py-1.5! text-xs! -mt-1.5"
          >
            <RefreshIcon className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
            Actualizar
          </Button>
        )}
      </div>

      {tracking ? (
        <div className="space-y-3">
          {/* Falló la relectura: se conserva lo mostrado y el motivo va tal cual. */}
          {refetchErrorMessage && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
            >
              <ErrorIcon className="w-4 h-4 shrink-0 mt-px" aria-hidden="true" />
              {refetchErrorMessage}
            </p>
          )}
          {tracking.mensaje && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300"
            >
              <InfoIcon className="w-4 h-4 shrink-0 mt-px" aria-hidden="true" />
              {tracking.mensaje}
            </p>
          )}
          {tracking.guias.map((guia) => (
            <TrackingGuiaBlock key={guia.guia} guia={guia} />
          ))}
          {tracking.atribucion && (
            <p className="text-[11px] text-slate-400 dark:text-slate-500">{tracking.atribucion}</p>
          )}
        </div>
      ) : isInitialError ? (
        <div className="space-y-3">
          <ErrorState title="No se pudo cargar el rastreo" message={shipmentTrackingErrorMessage(error)} />
          {/* Un 4xx da la misma respuesta al repetirlo: sin "Reintentar". */}
          {isRetryableLoadError(error) && (
            <div className="flex justify-end">
              <Button type="button" variant="secondary" onClick={refresh} disabled={refreshDisabled}>
                Reintentar
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Loader title="Consultando el rastreo..." className="py-8" />
      )}
    </section>
  );
}

function TrackingGuiaBlock({ guia }: { guia: ShipmentTrackingGuia }) {
  const now = useMinuteNow();
  const statusOnly = trackingStatusOnlyEvent(guia);
  const consultado =
    guia.vencido && guia.consultado_en
      ? ((now !== null ? formatRelativeTime(guia.consultado_en, now) : null) ??
        formatTrackingDate(guia.consultado_en))
      : null;

  return (
    <div className="rounded-xl border border-slate-100 dark:border-white/10 px-4 py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-mono text-sm font-semibold text-slate-700 dark:text-slate-200">{guia.guia}</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">{trackingGuiaBoxesLabel(guia)}</span>
        <StatusBadge status={guia.estatus} config={trackingStatusBadgeConfig(guia)} />
      </div>
      {guia.mensaje && <p className="text-xs text-slate-600 dark:text-slate-300">{guia.mensaje}</p>}
      {consultado && (
        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          Desactualizado · consultado {consultado.charAt(0).toLowerCase() + consultado.slice(1)}
        </p>
      )}
      {statusOnly && (
        // DHL dio solo el estatus, sin eventos: ese estatus como único evento.
        <div className="pt-1">
          <ActivityTimeline ariaLabel={`Estatus de la guía ${guia.guia}`}>
            <ActivityTimelineItem
              icon={<MapPinIcon className="w-4 h-4" aria-hidden="true" />}
              title={statusOnly.descripcion}
              meta={
                <>
                  {statusOnly.fecha && <span>{formatTrackingDate(statusOnly.fecha)}</span>}
                  {statusOnly.ubicacion && <span>{statusOnly.ubicacion}</span>}
                </>
              }
            />
          </ActivityTimeline>
        </div>
      )}
      {guia.eventos.length > 0 && (
        <div className="pt-1">
          <ActivityTimeline ariaLabel={`Eventos de la guía ${guia.guia}`}>
            {guia.eventos.map((evento, index) => (
              <ActivityTimelineItem
                // Sin id del backend: la posición dentro de la respuesta.
                key={`${evento.fecha}-${index}`}
                icon={<MapPinIcon className="w-4 h-4" aria-hidden="true" />}
                title={evento.descripcion || "—"}
                muted={index > 0}
                meta={
                  <>
                    <span>{formatTrackingDate(evento.fecha)}</span>
                    {evento.ubicacion && <span>{evento.ubicacion}</span>}
                  </>
                }
              />
            ))}
          </ActivityTimeline>
        </div>
      )}
    </div>
  );
}
