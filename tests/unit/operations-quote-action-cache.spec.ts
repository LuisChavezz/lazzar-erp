import { expect, test } from "@playwright/test";
import { QueryClient, QueryClientProvider, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { v1_api } from "@/src/api/v1.api";
import { useCreateQuote } from "@/src/features/quotes/hooks/useCreateQuote";
import { useUpdateQuote } from "@/src/features/quotes/hooks/useUpdateQuote";
import { useUpdatePedidoMesaControl } from "@/src/features/orders/hooks/useUpdatePedidoMesaControl";
import {
  applyOperationsQuoteActionResult,
  invalidatePedidosAfterFailedAction,
} from "@/src/features/operations/hooks/createOperationsQuoteMutation";
import type { OperationsQuoteActionResponse } from "@/src/features/operations/interfaces/operations-quote.interface";
import { operationsQuotesQueryKey } from "@/src/features/operations/hooks/useOperationsQuotes";
import { operationsQuoteKpisQueryKey } from "@/src/features/operations/hooks/useOperationsQuoteKpis";
import {
  invalidatePedidoLinesRewritten,
  invalidatePedidoLists,
} from "@/src/features/orders/hooks/invalidatePedidoLinesRewritten";

/**
 * EC-793: `aceptar-cambios` reescribe los renglones, servicios extras y totales
 * del pedido y responde `{ cotizacion, pedido_id }` (no `pedido`, que solo trae
 * `autorizar`). Las consultas de pedidos se invalidan con las reglas comunes de
 * `orders/hooks/invalidatePedidoLinesRewritten` (las mismas que la edición de
 * Mesa de Control), también cuando el POST falla sin saberse si se aplicó.
 * Corren con `npm run test:unit`.
 */

const PEDIDO_ID = 512;
const OTRO_PEDIDO_ID = 513;

const cotizacion: OperationsQuoteActionResponse["cotizacion"] = {
  id: 77,
  estatus: 3,
  autorizada_at: null,
  cambios_solicitados_at: null,
  updated_at: "2026-11-06T12:00:00Z",
  motivo_rechazo: null,
};

const ORDERS_LIST: QueryKey = ["orders", "full"];
const KPIS_MESA: QueryKey = ["orders", "kpis-mesa", {}];
const KPIS: QueryKey = ["pedido-kpis"];
const DETAIL: QueryKey = ["pedido-detail", PEDIDO_ID];
const OTRO_DETAIL: QueryKey = ["pedido-detail", OTRO_PEDIDO_ID];
const PROGRAMAR: QueryKey = ["pedido-programar", PEDIDO_ID];
const TRAZABILIDAD: QueryKey = ["pedido-trazabilidad", PEDIDO_ID];
const SCHEDULED: QueryKey = ["picking-onboarding", null];
/** Ajena a los pedidos: ninguna regla de pedidos debe tocarla. */
const AJENA: QueryKey = ["warehouses"];

const LISTS = [ORDERS_LIST, KPIS_MESA, KPIS];
const PER_PEDIDO = [DETAIL, OTRO_DETAIL, PROGRAMAR, TRAZABILIDAD, SCHEDULED];
const ALL = [...LISTS, ...PER_PEDIDO, AJENA];

const seed = () => {
  const queryClient = new QueryClient();
  for (const key of ALL) queryClient.setQueryData(key, {});
  return queryClient;
};

const invalidated = (queryClient: QueryClient) =>
  ALL.filter((key) => queryClient.getQueryState(key)?.isInvalidated);

const httpError = (status: number): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  const response = { status, statusText: "", headers: {}, config, data: {} } as AxiosResponse;
  return new AxiosError("Request failed", "ERR_BAD_RESPONSE", config, undefined, response);
};

const networkError = () =>
  new AxiosError("Network Error", "ERR_NETWORK", { headers: new AxiosHeaders() });

test.describe("reglas comunes de pedidos", () => {
  test("listados: `[\"orders\"]` por prefijo y `pedido-kpis`, nada por pedido", async () => {
    const queryClient = seed();
    await invalidatePedidoLists(queryClient);
    expect(invalidated(queryClient)).toEqual(LISTS);
  });

  test("renglones reescritos: listados, detalle, trazabilidad, programar y programados", async () => {
    const queryClient = seed();
    await invalidatePedidoLinesRewritten(queryClient);
    expect(invalidated(queryClient)).toEqual([...LISTS, ...PER_PEDIDO]);
  });
});

test.describe("éxito de una acción de mesa de control", () => {
  test("aceptar cambios (`pedido_id`) usa la regla de renglones reescritos", async () => {
    const queryClient = seed();
    await applyOperationsQuoteActionResult(queryClient, { cotizacion, pedido_id: PEDIDO_ID });
    expect(invalidated(queryClient)).toEqual([...LISTS, ...PER_PEDIDO]);
  });

  test("autorizar (`pedido`) solo invalida los listados", async () => {
    const queryClient = seed();
    await applyOperationsQuoteActionResult(queryClient, {
      cotizacion,
      pedido: { id: PEDIDO_ID, folio: "PED-1" },
    });
    expect(invalidated(queryClient)).toEqual(LISTS);
  });

  test("rechazar y rechazar cambios (sin pedido) no tocan pedidos", async () => {
    const queryClient = seed();
    await applyOperationsQuoteActionResult(queryClient, { cotizacion });
    expect(invalidated(queryClient)).toEqual([]);
  });
});

test.describe("error de una acción de mesa de control", () => {
  for (const [label, error] of [
    ["red caída", networkError()],
    ["500", httpError(500)],
    ["401 tras fallar el refresco", httpError(401)],
  ] as const) {
    test(`resultado incierto (${label}): aceptar cambios invalida como en el éxito`, () => {
      const queryClient = seed();
      invalidatePedidosAfterFailedAction(queryClient, error, "rewrites");
      expect(invalidated(queryClient)).toEqual([...LISTS, ...PER_PEDIDO]);
    });
  }

  test("resultado incierto: autorizar invalida solo los listados", () => {
    const queryClient = seed();
    invalidatePedidosAfterFailedAction(queryClient, networkError(), "creates");
    expect(invalidated(queryClient)).toEqual(LISTS);
  });

  test("resultado incierto: rechazar cambios no toca pedidos", () => {
    const queryClient = seed();
    invalidatePedidosAfterFailedAction(queryClient, networkError(), "none");
    expect(invalidated(queryClient)).toEqual([]);
  });

  for (const status of [400, 403, 404, 409]) {
    test(`rechazo definitivo (${status}): nada cambió, no se toca ningún pedido`, () => {
      const queryClient = seed();
      invalidatePedidosAfterFailedAction(queryClient, httpError(status), "rewrites");
      expect(invalidated(queryClient)).toEqual([]);
    });
  }
});

test.describe("indicadores del dashboard de mesa de control (EC-1043)", () => {
  test("toda acción invalida `mesa-control/kpis/` y no le escribe la fila", async () => {
    const queryClient = new QueryClient();
    const kpis = { total: 1 };
    queryClient.setQueryData(operationsQuotesQueryKey, [{ id: cotizacion.id, estatus: 2 }]);
    queryClient.setQueryData(operationsQuoteKpisQueryKey, kpis);
    await applyOperationsQuoteActionResult(queryClient, { cotizacion });
    expect(queryClient.getQueryState(operationsQuoteKpisQueryKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryData(operationsQuoteKpisQueryKey)).toBe(kpis);
  });

  test("la llave cuelga del prefijo que invalidan las mutaciones y notificaciones", () => {
    expect(operationsQuoteKpisQueryKey.slice(0, operationsQuotesQueryKey.length)).toEqual([
      ...operationsQuotesQueryKey,
    ]);
  });
});

/**
 * Mutaciones de Ventas que crean o editan cotizaciones (EC-1043): los
 * indicadores de Mesa de Control cuentan todos los estatus, así que también
 * invalidan `["operations-quotes"]` (bandeja y `kpis/`). Se montan los hooks
 * reales con `renderToString` y el `v1_api` responde sin red.
 */
test.describe("mutaciones de Ventas invalidan Mesa de Control (EC-1043)", () => {
  const MESA_KEYS = [operationsQuotesQueryKey, operationsQuoteKpisQueryKey];

  function mountMutation<T>(client: QueryClient, useHook: () => T): T {
    let out: T | undefined;
    // Mismo patrón que `catalog-selector-hooks.spec.ts`: el valor sale por un
    // callback, no reasignando una variable de fuera durante el render.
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

  let previousAdapter: typeof v1_api.defaults.adapter;
  test.beforeEach(() => {
    previousAdapter = v1_api.defaults.adapter;
    v1_api.defaults.adapter = async (config: InternalAxiosRequestConfig) => ({
      data: { id: 900 },
      status: 200,
      statusText: "OK",
      headers: { "content-type": "application/json" },
      config,
    });
  });
  test.afterEach(() => {
    v1_api.defaults.adapter = previousAdapter;
  });

  const seedMesa = () => {
    const client = new QueryClient();
    for (const key of MESA_KEYS) client.setQueryData(key, {});
    return client;
  };
  const mesaInvalidated = (client: QueryClient) =>
    MESA_KEYS.map((key) => client.getQueryState(key)?.isInvalidated);

  test("crear una cotización invalida la bandeja y los KPIs", async () => {
    const client = seedMesa();
    const mutation = mountMutation(client, () => useCreateQuote());
    await mutation.mutateAsync({} as Parameters<typeof mutation.mutateAsync>[0]);
    expect(mesaInvalidated(client)).toEqual([true, true]);
  });

  test("editar una cotización invalida la bandeja y los KPIs", async () => {
    const client = seedMesa();
    const mutation = mountMutation(client, () => useUpdateQuote());
    await mutation.mutateAsync({ quoteId: 900, payload: {} });
    expect(mesaInvalidated(client)).toEqual([true, true]);
  });

  test("editar una cotización que falla sin respuesta también invalida (el backend pudo guardar)", async () => {
    v1_api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
      throw new AxiosError("Network Error", "ERR_NETWORK", config);
    };
    const client = seedMesa();
    const mutation = mountMutation(client, () => useUpdateQuote());
    await expect(mutation.mutateAsync({ quoteId: 900, payload: {} })).rejects.toBeInstanceOf(AxiosError);
    expect(mesaInvalidated(client)).toEqual([true, true]);
  });

  test("editar un pedido en Mesa de Control invalida la bandeja y los KPIs", async () => {
    const client = seedMesa();
    const mutation = mountMutation(client, () => useUpdatePedidoMesaControl());
    await mutation.mutateAsync({
      pedidoId: 512,
      cotizacionId: 77,
      payload: {} as Parameters<typeof mutation.mutateAsync>[0]["payload"],
    });
    expect(mesaInvalidated(client)).toEqual([true, true]);
  });
});
