"use client";

import { useMemo } from "react";
import Link from "next/link";
import { compareAsc, isAfter, parseISO } from "date-fns";
import { GoogleCalendarIcon, ChevronRightIcon } from "@/src/components/Icons";
import { useGoogleUpcomingEvents } from "../hooks/useGoogleUpcomingEvents";
import { useGoogleCalendarStore } from "../stores/google-calendar.store";
import { EmptyUpcomingEvents } from "./EmptyUpcomingEvents";
import { EventItem } from "./EventItem";
import type { GoogleCalendarEvent } from "../interfaces/google.interface";
import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { GoogleReconnectButton } from "./GoogleReconnectButton";

const SALES_CALENDAR_PATH = "/sales/calendar";

// --- Componente principal ---

/**
 * Panel lateral de próximos eventos de Google Calendar.
 *
 * Muestra hasta 5 eventos futuros ordenados por fecha. Al hacer clic
 * sobre un evento, lo selecciona en la store para visualizar su detalle.
 *
 * `hideViewAll` oculta el enlace "Ver todo": lo pasa `GoogleCalendar`, donde el
 * panel ya vive dentro del calendario completo (sea cual sea el módulo). El
 * enlace tampoco se ofrece si la regla del proxy no deja abrir el calendario de
 * Ventas (`R-CRM-CALENDAR`, EC-813).
 */
export const GoogleUpcomingEvents = ({ hideViewAll = false }: { hideViewAll?: boolean }) => {
  const { data, isLoading, isFetching, isInitialError, refetch, reconnectError } = useGoogleUpcomingEvents();
  const selectedEventId = useGoogleCalendarStore((s) => s.selectedEventId);
  const setSelectedEventId = useGoogleCalendarStore((s) => s.setSelectedEventId);
  // Mientras la sesión resuelve, el hueco del enlace (el mismo de la carga).
  const { isPending: isAccessPending, canOpen } = useRouteAccess();
  const showViewAll = !hideViewAll && canOpen(SALES_CALENDAR_PATH);
  const showViewAllSkeleton = !hideViewAll && isAccessPending;

  const upcomingEvents = useMemo<GoogleCalendarEvent[]>(() => {
    if (!data?.events) return [];
    const now = new Date();
    return data.events
      .filter((e) => e.status !== "cancelled" && isAfter(parseISO(e.start), now))
      .sort((a, b) => compareAsc(parseISO(a.start), parseISO(b.start)))
      .slice(0, 5);
  }, [data]);

  if (isLoading) {
    return (
      <section className="bg-white dark:bg-black border border-slate-200 dark:border-white/10 rounded-xl shadow-sm p-6 flex flex-col">
        <div className="flex items-center justify-between gap-2 mb-6">
          <div className="flex items-center gap-2">
            <GoogleCalendarIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <h3 className="font-bold text-slate-800 dark:text-white text-sm">Próximos eventos</h3>
          </div>
          {!hideViewAll && (
            <div className="w-16" aria-hidden="true">
              <div className="h-4 rounded-full bg-slate-200 dark:bg-slate-700 animate-pulse" />
            </div>
          )}
        </div>
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-12 bg-slate-100 dark:bg-slate-800 rounded-xl animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  return (
    <section className="bg-white dark:bg-black border border-slate-200 dark:border-white/10 rounded-xl shadow-sm p-6 flex flex-col">
      <div className="flex items-center justify-between gap-2 mb-6">
        <div className="flex items-center gap-2">
          <GoogleCalendarIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <h3 className="font-bold text-slate-800 dark:text-white text-sm">Próximos eventos</h3>
        </div>
        {showViewAllSkeleton && (
          <div className="w-16" aria-hidden="true">
            <div className="h-4 rounded-full bg-slate-200 dark:bg-slate-700 animate-pulse" />
          </div>
        )}
        {showViewAll && (
          <Link
            href={SALES_CALENDAR_PATH}
            className="inline-flex items-center gap-0.5 text-[0.68rem] font-semibold text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 transition-colors"
            aria-label="Ver calendario completo"
          >
            Ver todo
            <ChevronRightIcon className="w-3 h-3" aria-hidden="true" />
          </Link>
        )}
      </div>

      {!!reconnectError && (
        // Acceso a Google revocado (nucleo-erp#1773), en la carga inicial o en un
        // refetch (los eventos ya pintados siguen abajo): reintentar daría lo
        // mismo. Dentro del calendario (`hideViewAll`) el botón es el de su aviso:
        // aquí solo el mensaje, para no mostrar dos.
        <SectionErrorNotice
          variant="inline"
          message={extractErrorMessage(reconnectError, "Vuelve a conectar tu cuenta de Google para ver tus eventos.")}
          action={hideViewAll ? undefined : <GoogleReconnectButton />}
        />
      )}
      {!!reconnectError && isInitialError ? null : isInitialError ? (
        // Sin esto, una carga fallida se leía como "no hay próximos eventos".
        <SectionErrorNotice
          variant="inline"
          message="No se pudieron cargar tus eventos."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : upcomingEvents.length === 0 ? (
        // Con el acceso revocado, una lista vacía es de antes: no se afirma
        // "sin próximos eventos" junto al aviso de reconectar.
        reconnectError ? null : <EmptyUpcomingEvents />
      ) : (
        <div className="relative pl-4 border-l border-slate-200 dark:border-slate-800 space-y-6">
          {upcomingEvents.map((event, index) => (
            <EventItem
              key={event.id}
              event={event}
              index={index}
              isSelected={event.id === selectedEventId}
              onClick={setSelectedEventId}
            />
          ))}
        </div>
      )}
    </section>
  );
};
