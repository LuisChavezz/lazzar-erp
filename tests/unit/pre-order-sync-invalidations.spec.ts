import { expect, test } from "@playwright/test";
import { MutationObserver, QueryClient, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import toast from "react-hot-toast";
import { invalidatePreOrderSync } from "@/src/features/pre-orders/hooks/invalidatePreOrderSync";
import type { SampleSkuOnboardingPayload } from "@/src/features/special-orders/interfaces/special-order.interface";
import { sampleSkuOnboardingMutationOptions } from "@/src/features/special-orders/hooks/useCreateSampleSkuOnboarding";

/**
 * Pruebas unitarias de EC-1129: lo que el backend cambia al sincronizar la
 * pre-orden de un pedido especial (`sincronizar_pre_orden`) se invalida con
 * `invalidatePreOrderSync`, y el alta de SKU de muestra
 * (`sampleSkuOnboardingMutationOptions`) lo llama sin perder sus invalidaciones
 * de antes. Sin React: la mutación corre con un `MutationObserver` sobre un
 * `QueryClient` real, con `v1_api.post` y los toasts sustituidos. Corren con
 * `npm run test:unit`.
 */

const PEDIDO_ID = 412;

const PRE_ORDER_SYNC_KEYS: QueryKey[] = [
  ["pre-orders"],
  ["pre-order-disponibilidad"],
  ["purchase-needs"],
];

const httpError = (status: number, data: unknown): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  const response = { status, statusText: "", headers: {}, config, data } as AxiosResponse;
  return new AxiosError("Request failed", "ERR_BAD_REQUEST", config, undefined, response);
};

/** `QueryClient` real que anota cada llave invalidada, en orden. */
const recordingClient = () => {
  const invalidated: QueryKey[] = [];
  const queryClient = new QueryClient();
  const originalInvalidate = queryClient.invalidateQueries.bind(queryClient);
  queryClient.invalidateQueries = ((filters?: { queryKey?: QueryKey }) => {
    if (filters?.queryKey) invalidated.push(filters.queryKey);
    return originalInvalidate(filters);
  }) as typeof queryClient.invalidateQueries;
  return { queryClient, invalidated };
};

/** Ejecuta UN alta; `respond` devuelve los datos del `201` o lanza el error. */
const runOnboarding = async (respond: () => unknown) => {
  const { queryClient, invalidated } = recordingClient();
  const toasts: string[] = [];
  const { v1_api } = await import("@/src/api/v1.api");
  const originalPost = v1_api.post;
  const originalError = toast.error;
  v1_api.post = (async (url: string) => {
    if (!url.includes(`/produccion/pedidos-especiales/${PEDIDO_ID}/variante-onboarding/`)) {
      throw new Error(`POST inesperado en la prueba: ${url}`);
    }
    return { data: respond() };
  }) as typeof v1_api.post;
  toast.error = ((message: string) => {
    toasts.push(message);
    return "";
  }) as typeof toast.error;

  try {
    const observer = new MutationObserver(
      queryClient,
      sampleSkuOnboardingMutationOptions(queryClient, PEDIDO_ID),
    );
    await observer.mutate({} as SampleSkuOnboardingPayload).catch(() => undefined);
  } finally {
    v1_api.post = originalPost;
    toast.error = originalError;
  }
  return { invalidated, toasts };
};

test.describe("invalidatePreOrderSync (EC-1129)", () => {
  test("invalida por prefijo pre-órdenes, disponibilidad y necesidades de compra", async () => {
    const { queryClient, invalidated } = recordingClient();
    await invalidatePreOrderSync(queryClient);
    expect(invalidated).toEqual(PRE_ORDER_SYNC_KEYS);
  });

  test("el prefijo cubre la pre-orden por pedido y los conteos del badge", async () => {
    const queryClient = new QueryClient();
    const byPedido = ["pre-orders", "by-pedido", PEDIDO_ID];
    const resumen = ["pre-orders", "resumen-estatus", {}];
    const needs = ["purchase-needs", "summary"];
    for (const key of [byPedido, resumen, needs]) queryClient.setQueryData(key, []);
    await invalidatePreOrderSync(queryClient);
    for (const key of [byPedido, resumen, needs]) {
      expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });
});

test.describe("sampleSkuOnboardingMutationOptions: invalidaciones (EC-1129)", () => {
  test("éxito: las invalidaciones de antes más las de la pre-orden sincronizada", async () => {
    const run = await runOnboarding(() => [{ id: 90, talla_nombre: "M" }]);
    expect(run.invalidated).toEqual([
      ["special-order-detail", PEDIDO_ID],
      ["special-orders"],
      ["pedido-detail", PEDIDO_ID],
      ["production-variants"],
      ["product-variants"],
      ...PRE_ORDER_SYNC_KEYS,
    ]);
    expect(run.toasts).toEqual([]);
  });

  test("rechazo por línea obsoleta: solo relee el detalle, no la pre-orden", async () => {
    const run = await runOnboarding(() => {
      throw httpError(400, { pedido_detalle_id: ["La línea ya tiene SKU de producción."] });
    });
    expect(run.invalidated).toEqual([["special-order-detail", PEDIDO_ID]]);
    expect(run.toasts).toHaveLength(1);
  });
});
