import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { GoogleEventsResponse } from "../interfaces/google.interface";
import { googleGetCalendarEvents } from "../services/actions";
import { GOOGLE_UPCOMING_EVENTS_KEY, upcomingEventsRequestParams } from "../utils/calendarRange";
import { retryCalendarEvents } from "./useGoogleCalendarEvents";
import { isGoogleReconnectRequired } from "../utils/googleReconnect";
import { useQueryLastError } from "./useQueryLastError";
import { useSyncGoogleStatusOnReconnect } from "./useSyncGoogleStatusOnReconnect";

/**
 * Eventos de «Próximos eventos» (EC-1042): UNA petición corta, desde ahora y sin
 * fin de rango (`upcomingEventsRequestParams`). No sigue `nextPageToken`: la
 * primera página, ordenada por inicio, ya trae los siguientes, y el panel solo
 * pinta 5.
 *
 * La llave es fija (`GOOGLE_UPCOMING_EVENTS_KEY`): `timeMin` se calcula dentro
 * del `queryFn`, así que cada petición y cada refetch salen con la hora del
 * momento, también con la pestaña abierta de un día para otro. La llave cuelga
 * de `GOOGLE_CALENDAR_EVENTS_KEY`, así que crear un evento también la invalida.
 *
 * Es una consulta aparte de la del calendario (`useGoogleCalendarEvents`, por
 * rango visible) aunque compartan pantalla: cada una pide lo que pinta.
 */
export const useGoogleUpcomingEvents = () => {
  // `reconnect_required` también en un refetch con eventos ya pintados: sin el
  // toast genérico, el panel ofrece reconectar (ver `useGoogleCalendarEvents`).
  const reconnectError = useQueryLastError(GOOGLE_UPCOMING_EVENTS_KEY);
  const reconnectRequired = isGoogleReconnectRequired(reconnectError);
  useSyncGoogleStatusOnReconnect(reconnectRequired ? reconnectError : null);
  const { data, isLoading, isFetching, isInitialError, refetch } =
    useGuardedQuery<GoogleEventsResponse>(
      {
        queryKey: GOOGLE_UPCOMING_EVENTS_KEY,
        // Sin el `signal` de TanStack a propósito: `GoogleCalendar` monta este
        // panel en su skeleton y otra vez en la vista cargada. Con el `signal`,
        // desmontarlo cancelaba la petición en vuelo y el remontaje la repetía;
        // sin él, el nuevo montaje se suma a la misma petición.
        queryFn: async () => {
          const response = await googleGetCalendarEvents(upcomingEventsRequestParams());
          return { ok: true, events: response.events ?? [] };
        },
        retry: retryCalendarEvents,
      },
      {
        toastId: "google-upcoming-events",
        errorMessage: "No se pudieron actualizar tus próximos eventos.",
        silent: reconnectRequired,
      },
    );

  return {
    data,
    isLoading,
    isFetching,
    isInitialError,
    refetch,
    /** El error `reconnect_required` vigente (carga inicial o refetch), o `null`. */
    reconnectError: reconnectRequired ? reconnectError : null,
  };
};
