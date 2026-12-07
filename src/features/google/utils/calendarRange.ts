import { getMexicoTimeHHMM, getMexicoTodayDate, toMexicoIsoDateTime } from "@/src/utils/mexicoTime";

/**
 * Rango que pinta el calendario (`datesSet` de FullCalendar): `start` incluido,
 * `end` EXCLUIDO, ambos a medianoche local. Se guarda como ISO para que dos
 * rangos iguales se comparen por valor (no vuelven a renderizar ni a pedir).
 */
export interface CalendarVisibleRange {
  timeMin: string;
  timeMax: string;
}

/** Rango visible → parámetros `timeMin`/`timeMax` del backend (ISO 8601, UTC). */
export const toCalendarRange = (start: Date, end: Date): CalendarVisibleRange => ({
  timeMin: start.toISOString(),
  timeMax: end.toISOString(),
});

export const isSameCalendarRange = (a: CalendarVisibleRange, b: CalendarVisibleRange) =>
  a.timeMin === b.timeMin && a.timeMax === b.timeMax;

/**
 * Rango que pinta la vista de MES de FullCalendar para la fecha dada, con la
 * configuración de `GoogleCalendar` (`firstDay={0}`, `fixedWeekCount={false}`):
 * del domingo de la semana del día 1 al domingo siguiente a la semana del
 * último día. Es solo el rango INICIAL, para pedir los eventos antes de que el
 * calendario se monte; en cuanto FullCalendar reporta su rango (`datesSet`),
 * manda ese.
 */
export const monthGridRange = (date: Date): CalendarVisibleRange => {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const end = new Date(last.getFullYear(), last.getMonth(), last.getDate() + (7 - last.getDay()));
  return toCalendarRange(start, end);
};

/** Llave de la consulta de eventos de un rango (prefijo común para invalidar). */
export const GOOGLE_CALENDAR_EVENTS_KEY = ["google", "calendar", "events"] as const;

export const googleCalendarEventsQueryKey = (params: Record<string, string>) =>
  [...GOOGLE_CALENDAR_EVENTS_KEY, params] as const;

/**
 * Eventos que pide «Próximos eventos»: el panel muestra 5, y el margen cubre los
 * que el backend devuelve aunque el panel los descarte (los que están en curso
 * y los cancelados).
 */
export const UPCOMING_EVENTS_MAX_RESULTS = 20;

/** Parámetros fijos de «Próximos eventos»: los que van en su llave. */
export const UPCOMING_EVENTS_STATIC_PARAMS = {
  maxResults: String(UPCOMING_EVENTS_MAX_RESULTS),
} as const;

/**
 * Llave de «Próximos eventos»: fija, SIN `timeMin` (se resuelve al pedir), y
 * bajo el mismo prefijo que invalida el alta de un evento.
 */
export const GOOGLE_UPCOMING_EVENTS_KEY = [
  ...GOOGLE_CALENDAR_EVENTS_KEY,
  "upcoming",
  UPCOMING_EVENTS_STATIC_PARAMS,
] as const;

/**
 * Parámetros de la petición de «Próximos eventos» (EC-1042), armados al PEDIR:
 * desde el instante actual (en hora de México), sin `timeMax` y una sola
 * página. Google filtra `timeMin` por la hora de FIN y el backend ordena por
 * inicio (`orderBy=startTime`), así que la página trae lo que está en curso y
 * después los siguientes, estén a la distancia que estén. Desde la medianoche,
 * lo que ya terminó hoy llenaba la página en un día cargado.
 */
export const upcomingEventsRequestParams = (now: Date = new Date()): Record<string, string> => {
  // Al minuto: lo que empezó en este minuto entra y el panel lo descarta.
  // `toMexicoIsoDateTime` solo da `null` en una hora que no existe en México.
  const timeMin =
    toMexicoIsoDateTime(getMexicoTodayDate(now), getMexicoTimeHHMM(now.toISOString())) ??
    now.toISOString();
  return { timeMin, ...UPCOMING_EVENTS_STATIC_PARAMS };
};

/** Parámetros de la petición de un rango (por página: `maxResults`). */
export const toCalendarEventsParams = (
  range: CalendarVisibleRange,
  maxResults: number,
): Record<string, string> => ({
  timeMin: range.timeMin,
  timeMax: range.timeMax,
  maxResults: String(maxResults),
});
