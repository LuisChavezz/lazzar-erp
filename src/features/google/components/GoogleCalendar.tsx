"use client";

import FullCalendar from "@fullcalendar/react";
import type { DatesSetArg, EventInput } from "@fullcalendar/core";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin from "@fullcalendar/interaction";
import type { DateClickArg } from "@fullcalendar/interaction";
import esLocale from "@fullcalendar/core/locales/es";
import { useRef, useState, useMemo, lazy, Suspense } from "react";
import { DropdownMenu } from "@radix-ui/themes";
import Calendar from "@/src/components/Calendar";
import { CheckIcon, ChevronDownIcon, PlusIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { DIALOG_WIDTH_FORM } from "@/src/constants/dialogWidths";

const GoogleCalendarEventForm = lazy(() => import("./GoogleCalendarEventForm"));
import { useGoogleCalendarEvents } from "../hooks/useGoogleCalendarEvents";
import { useQueryLastError } from "../hooks/useQueryLastError";
import { isGoogleReconnectRequired } from "../utils/googleReconnect";
import {
  GOOGLE_UPCOMING_EVENTS_KEY,
  isSameCalendarRange,
  monthGridRange,
  toCalendarRange,
} from "../utils/calendarRange";
import { useGoogleCalendarStore } from "../stores/google-calendar.store";
import { GoogleUpcomingEvents } from "./GoogleUpcomingEvents";
import { GoogleEventDetails } from "./GoogleEventDetails";
import { GoogleReconnectButton } from "./GoogleReconnectButton";
import {
  type CalendarView,
  VIEW_OPTIONS,
  EVENT_TIME_FORMAT,
  DAY_VIEW_TIME_FORMAT,
  getEventClass,
} from "../constants/googleCalendar";

/**
 * Altura de la sección de calendario: ocupa el alto disponible bajo el
 * header/padding de `(Main)/layout.tsx` para que SOLO el contenido interno
 * (grilla del calendario o panel lateral) haga scroll, nunca la página
 * completa. Offsets medidos contra ese layout, ya sin el párrafo descriptivo
 * que quitamos de `page.tsx` (single child ⇒ sin gap de `space-y` propio):
 * mobile = header fijo (80px, `pt-20`) + `pb-6` (24px); desktop = `Header` en
 * flujo (80px) + `md:pb-12` (48px). Si ese layout cambia, reajustar aquí.
 */
const CALENDAR_HEIGHT_CLASS = "h-[calc(100dvh-104px)] md:h-[calc(100dvh-128px)] min-h-[420px]";

/**
 * El aviso arriba de la grilla, compacto en móvil: el título (hasta dos líneas)
 * junto al botón, y el mensaje solo para lectores de pantalla, para que la
 * celda de alto fijo (`CALENDAR_HEIGHT_CLASS`) deje la grilla usable. Desde `md`
 * es el aviso completo de siempre. Ajusta el marcado de `SectionErrorNotice`
 * desde fuera (su caja, el título y el mensaje).
 */
const CALENDAR_NOTICE_CLASS =
  "shrink-0 [&>div]:items-center [&>div]:py-2.5 md:[&>div]:items-start md:[&>div]:py-4 [&_p:first-child]:line-clamp-2 md:[&_p:first-child]:line-clamp-none [&_p+p]:sr-only md:[&_p+p]:not-sr-only";

export const GoogleCalendar = () => {
  const calendarRef = useRef<FullCalendar | null>(null);
  const [currentView, setCurrentView] = useState<CalendarView>("dayGridMonth");
  const [isFormOpen, setIsFormOpen] = useState(false);
  // Fecha preseleccionada al hacer clic en un día del calendario (YYYY-MM-DD).
  const [selectedDate, setSelectedDate] = useState<string>("");
  // Una sesión por apertura: es la `key` del formulario, así cada apertura monta
  // uno nuevo. Con solo `selectedDate`, reabrir con "+" mientras el diálogo
  // aún animaba su salida reutilizaba el formulario ya enviado (valores viejos
  // y candado de salida tomado: "Crear evento" no hacía nada).
  const [formSession, setFormSession] = useState(0);

  const openForm = (date: string) => {
    setSelectedDate(date);
    setFormSession((n) => n + 1);
    setIsFormOpen(true);
  };

  // Rango VISIBLE del calendario: cada mes o día navegado pide solo sus
  // eventos (antes, una ventana fija de -2/+6 meses dejaba vacío, sin aviso,
  // cualquier mes fuera de ella). El inicial es el mes actual, para pedir antes
  // de montar FullCalendar; luego manda su `datesSet`.
  const [range, setRange] = useState(() => monthGridRange(new Date()));

  const handleDatesSet = (arg: DatesSetArg) => {
    const next = toCalendarRange(arg.start, arg.end);
    setRange((prev) => (isSameCalendarRange(prev, next) ? prev : next));
  };

  const { data, isLoading, isFetching, isPlaceholderData, isInitialError, error, refetch, reconnectError } =
    useGoogleCalendarEvents({
      timeMin: range.timeMin,
      timeMax: range.timeMax,
      keepPreviousRange: true,
    });
  const rawEvents = data?.events;

  // "Reconectar Google" de la página: el del rango visible o, si solo falló
  // «Próximos eventos» (el rango venía fresco de la caché, o la grilla aún
  // carga), el de ese panel, que dentro del calendario no tiene botón propio.
  const upcomingLastError = useQueryLastError(GOOGLE_UPCOMING_EVENTS_KEY);
  const pageReconnectError =
    reconnectError ?? (isGoogleReconnectRequired(upcomingLastError) ? upcomingLastError : null);
  const reconnectNotice = pageReconnectError ? (
    <div className={CALENDAR_NOTICE_CLASS}>
      <SectionErrorNotice
        title="Vuelve a conectar tu cuenta de Google"
        message={extractErrorMessage(pageReconnectError, "Google rechazó el acceso a tu calendario.")}
        action={<GoogleReconnectButton rounded="full" shortLabelOnMobile />}
      />
    </div>
  ) : null;

  const setSelectedEventId = useGoogleCalendarStore((s) => s.setSelectedEventId);

  // Adapta los eventos de Google Calendar al formato EventInput de FullCalendar.
  // No se incluye `url` para evitar que FullCalendar redireccione al hacer clic.
  const calendarEvents = useMemo<EventInput[]>(() => {
    if (!rawEvents) return [];
    return rawEvents
      .filter((event) => event.status !== "cancelled")
      .map((event) => ({
        id: event.id,
        title: event.summary,
        start: event.start,
        end: event.end,
        classNames: [getEventClass(event.status)],
        extendedProps: {
          description: event.description,
          location: event.location,
          creator: event.creator,
          status: event.status,
          htmlLink: event.htmlLink,
        },
      }));
  }, [rawEvents]);

  const handleViewChange = (view: CalendarView) => {
    setCurrentView(view);
    calendarRef.current?.getApi().changeView(view);
  };

  // Abre el modal de nuevo evento con la fecha del día clicado preseleccionada.
  const handleDateClick = (info: DateClickArg) => {
    openForm(info.dateStr);
  };

  // Skeleton solo en la PRIMERA carga; al navegar se conservan los eventos del
  // rango anterior (atenuados) hasta que llegan los del nuevo.
  if (isLoading) {
    return (
      <div
        className={`grid grid-cols-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-1 ${CALENDAR_HEIGHT_CLASS}`}
      >
        <div className="min-w-0 h-full min-h-0 flex flex-col gap-3">
          {reconnectNotice}
          <div className="sales-fullcalendar-theme sales-fullcalendar-loading flex-1 min-h-0" />
        </div>
        <div className="min-h-0 overflow-y-auto space-y-4">
          <GoogleUpcomingEvents hideViewAll />
        </div>
      </div>
);
  }

  return (
    <div
      className={`grid grid-cols-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:grid-rows-1 ${CALENDAR_HEIGHT_CLASS}`}
    >
      {/* Calendario principal: el aviso (si lo hay) y debajo la grilla */}
      <div className="min-w-0 h-full min-h-0 flex flex-col gap-3">
        {/* Carga fallida del rango visible: el aviso con "Reintentar" arriba del
            calendario, nunca un mes vacío que haga pensar que no hay eventos.
            Va en su propio bloque, no encima de la grilla, para que esta siga
            visible y usable; el calendario sigue montado para que reintentar no
            lo regrese al mes actual. Si Google revocó el acceso
            (`reconnect_required`, nucleo-erp#1773), "Reconectar Google" en lugar
            de "Reintentar", también si fue un refetch: los eventos ya pintados
            siguen en la grilla. */}
        {reconnectNotice ??
          (isInitialError && (
            <div className={CALENDAR_NOTICE_CLASS}>
              <SectionErrorNotice
                title="No se pudo cargar tu calendario"
                message={extractErrorMessage(error, "Ocurrió un problema al consultar tus eventos de Google Calendar.")}
                onRetry={() => void refetch()}
                isRetrying={isFetching}
              />
            </div>
          ))}
        <div
          className={`sales-fullcalendar-theme min-w-0 flex-1 min-h-0 relative transition-opacity duration-200 ${
            isPlaceholderData ? "opacity-60" : ""
          }`}
          aria-busy={isPlaceholderData || undefined}
        >
          {/* Selector de vista y botón nuevo evento — flotando sobre el área derecha del header */}
          <div className="absolute top-2 right-2 z-10 flex items-stretch gap-1.5">
            <button
              type="button"
              aria-label="Nuevo evento de Google Calendar"
              onClick={() => openForm("")}
              className="inline-flex items-center gap-1 rounded-md cursor-pointer border border-[#d1e1f5] dark:border-zinc-700 bg-[#f8fbff] dark:bg-zinc-800 text-[0.68rem] font-bold uppercase text-[#0f172a] dark:text-zinc-200 px-[0.45rem] py-[0.22rem] hover:bg-[#eef5ff] dark:hover:bg-zinc-700 transition-colors"
            >
              <PlusIcon className="h-3 w-3" aria-hidden="true" />
            </button>
            <DropdownMenu.Root>
              <DropdownMenu.Trigger>
                <button
                  type="button"
                  aria-label="Seleccionar vista del calendario"
                  className="inline-flex items-center gap-0.5 rounded-md cursor-pointer border border-[#d1e1f5] dark:border-zinc-700 bg-[#f8fbff] dark:bg-zinc-800 text-[0.68rem] font-bold uppercase text-[#0f172a] dark:text-zinc-200 px-[0.45rem] py-[0.22rem] hover:bg-[#eef5ff] dark:hover:bg-zinc-700 transition-colors"
                >
                  {VIEW_OPTIONS.find((v) => v.value === currentView)?.label}
                  <ChevronDownIcon className="h-1.5 w-1.5" aria-hidden="true" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Content
                align="end"
                className="bg-white! dark:bg-zinc-900! min-w-28 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 z-50 p-1"
              >
                {VIEW_OPTIONS.map(({ value, label }) => (
                  <DropdownMenu.Item
                    key={value}
                    onSelect={() => handleViewChange(value)}
                    className={[
                      "flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer! outline-none transition-colors",
                      currentView === value
                        ? "text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/30"
                        : "text-slate-600 dark:text-slate-300 data-highlighted:bg-slate-50 dark:data-highlighted:bg-white/5 data-highlighted:text-sky-600 dark:data-highlighted:text-sky-400",
                    ].join(" ")}
                  >
                    <span className="flex w-3 items-center justify-center">
                      {currentView === value && (
                        <CheckIcon className="h-2.5 w-2.5" aria-hidden="true" />
                      )}
                    </span>
                    {label}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Root>
          </div>

          <Calendar
            ref={calendarRef}
            plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
            locales={[esLocale]}
            locale="es"
            initialView="dayGridMonth"
            headerToolbar={{
              left: "prev,next today",
              center: "title",
              right: "",
            }}
            buttonText={{ today: "Hoy" }}
            firstDay={0}
            dayHeaderContent={(arg) => arg.text.replace(".", "").toUpperCase()}
            displayEventTime={true}
            eventTimeFormat={currentView === "timeGridDay" ? DAY_VIEW_TIME_FORMAT : EVENT_TIME_FORMAT}
            slotLabelFormat={DAY_VIEW_TIME_FORMAT}
            displayEventEnd={currentView === "timeGridDay"}
            dayMaxEventRows={1}
            fixedWeekCount={false}
            expandRows
            editable={false}
            events={calendarEvents}
            datesSet={handleDatesSet}
            dateClick={handleDateClick}
            eventClick={(arg) => {
              // Previene la redirección nativa de FullCalendar si el evento tiene url
              arg.jsEvent.preventDefault();
              setSelectedEventId(arg.event.id);
            }}
            height="100%"
          />
        </div>
      </div>

      {/* Panel lateral: próximos eventos + detalle del evento seleccionado — scroll interno propio */}
      <div className="h-full min-h-0 overflow-y-auto">
        <div className="space-y-4">
          <GoogleEventDetails events={rawEvents} />
          <GoogleUpcomingEvents hideViewAll />
        </div>
      </div>

      {/* Diálogo de creación de evento */}
      <MainDialog
        title="Nuevo evento de Google Calendar"
        description="Programa un evento en tu Google Calendar."
        open={isFormOpen}
        onOpenChange={(open) => {
          setIsFormOpen(open);
          if (!open) setSelectedDate("");
        }}
        maxWidth={DIALOG_WIDTH_FORM}
      >
        <Suspense fallback={null}>
          {/* Una `key` por apertura (`formSession`): formulario nuevo cada vez. */}
          <GoogleCalendarEventForm
            key={formSession}
            initialDate={selectedDate || undefined}
            onSuccess={() => {
              setIsFormOpen(false);
              setSelectedDate("");
            }}
          />
        </Suspense>
      </MainDialog>
    </div>
  );
};
