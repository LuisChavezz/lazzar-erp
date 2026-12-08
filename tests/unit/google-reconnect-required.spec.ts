import { expect, test } from "@playwright/test";
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { useGoogleUpcomingEvents } from "@/src/features/google/hooks/useGoogleUpcomingEvents";
import { useGoogleCalendarEvents } from "@/src/features/google/hooks/useGoogleCalendarEvents";
import {
  GOOGLE_UPCOMING_EVENTS_KEY,
  googleCalendarEventsQueryKey,
  toCalendarEventsParams,
} from "@/src/features/google/utils/calendarRange";
import { isGoogleReconnectRequired } from "@/src/features/google/utils/googleReconnect";
import { subscribeToQueryUpdates } from "@/src/features/google/hooks/useQueryLastError";
import { hashKey } from "@tanstack/react-query";

/**
 * EC-1074 (revisión): un refetch que responde `400 reconnect_required`
 * (nucleo-erp#1773) con eventos ya cargados conserva los eventos y expone
 * `reconnectError`, que la pantalla usa para "Reconectar Google" (y para callar
 * el toast genérico: `silent`). Se renderiza en el servidor sobre un
 * `QueryClient` con la consulta ya en ese estado.
 *
 * El toast en sí no se prueba aquí: sale en un efecto, y `renderToString` no
 * ejecuta efectos.
 */

const config = { headers: new AxiosHeaders() };
const withStatus = (status: number, data: unknown) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", config, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config,
  });

const reconnect = () =>
  withStatus(400, { ok: false, error: "Google rechazó el acceso a tu calendario.", reconnect_required: true });

const EVENTS = { ok: true, events: [{ id: "e1", summary: "Junta", start: "2099-01-01T10:00:00Z", end: "2099-01-01T11:00:00Z", status: "confirmed" }] };

/** La consulta `queryKey` con eventos ya cargados y un refetch fallido con `error`. */
const seedRefetchFailure = (client: QueryClient, queryKey: QueryKey, error: unknown) => {
  client.setQueryData(queryKey, EVENTS);
  client.getQueryCache().find({ queryKey, exact: true })!.setState({
    status: "error",
    fetchStatus: "idle",
    error: error as Error,
    errorUpdatedAt: Date.now(),
  });
};

function run<T>(seed: (client: QueryClient) => void, useHook: () => T): T {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  seed(client);
  let out: T | undefined;
  const Probe = ({ onRender }: { onRender: (value: T) => void }) => {
    onRender(useHook());
    return null;
  };
  renderToString(
    createElement(
      QueryClientProvider,
      { client },
      createElement(Probe, {
        onRender: (value: T) => {
          out = value;
        },
      }),
    ),
  );
  return out as T;
}

test("isGoogleReconnectRequired: solo el 400 con reconnect_required: true", () => {
  expect(isGoogleReconnectRequired(reconnect())).toBe(true);
  expect(isGoogleReconnectRequired(withStatus(400, { ok: false, error: "Parámetros." }))).toBe(false);
  expect(isGoogleReconnectRequired(withStatus(502, { reconnect_required: true }))).toBe(false);
  expect(isGoogleReconnectRequired(new Error("x"))).toBe(false);
});

test("próximos eventos: refetch con reconnect_required conserva los eventos y pide reconectar", () => {
  const error = reconnect();
  const result = run((client) => seedRefetchFailure(client, GOOGLE_UPCOMING_EVENTS_KEY, error), useGoogleUpcomingEvents);
  expect(result.data).toEqual(EVENTS);
  expect(result.isInitialError).toBe(false);
  expect(result.reconnectError).toBe(error);
});

test("próximos eventos: otro refetch fallido no pide reconectar", () => {
  const result = run(
    (client) => seedRefetchFailure(client, GOOGLE_UPCOMING_EVENTS_KEY, withStatus(502, { ok: false })),
    useGoogleUpcomingEvents,
  );
  expect(result.data).toEqual(EVENTS);
  expect(result.reconnectError).toBeNull();
});

test("calendario: refetch con reconnect_required del rango visible pide reconectar", () => {
  const range = { timeMin: "2099-01-01T06:00:00.000Z", timeMax: "2099-02-01T06:00:00.000Z" };
  const queryKey = googleCalendarEventsQueryKey(toCalendarEventsParams(range, 250));
  const error = reconnect();
  const result = run(
    (client) => seedRefetchFailure(client, queryKey, error),
    () => useGoogleCalendarEvents(range),
  );
  expect(result.data).toEqual(EVENTS);
  expect(result.isInitialError).toBe(false);
  expect(result.reconnectError).toBe(error);
});

test("useQueryLastError: solo avisa por cambios de SU consulta, nunca por el alta de otra", () => {
  // Avisar por el `added` de otra consulta (que se crea en el render de otro
  // componente) actualizaba este en pleno render ajeno: "Cannot update a
  // component while rendering a different component".
  const client = new QueryClient();
  const own: QueryKey = ["google", "calendar", "events", "propia"];
  let calls = 0;
  const unsubscribe = subscribeToQueryUpdates(client.getQueryCache(), hashKey(own), () => {
    calls += 1;
  });

  client.getQueryCache().build(client, { queryKey: ["google", "calendar", "events", "otra"] });
  expect(calls).toBe(0);
  client.setQueryData(["google", "calendar", "events", "otra"], EVENTS);
  expect(calls).toBe(0);

  client.setQueryData(own, EVENTS);
  expect(calls).toBeGreaterThan(0);

  const before = calls;
  client.getQueryCache().find({ queryKey: own, exact: true })!.setState({ status: "error", error: reconnect() });
  expect(calls).toBe(before + 1);

  unsubscribe();
});
