import { expect, test } from "@playwright/test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  PEDIDO_AMOUNTS_VISIBILITY_CACHE_OPTIONS,
  pedidoAmountsVisibilityQueryKey,
} from "@/src/features/orders/constants/ordersQueryKeys";

/**
 * Caché de `usePedidoAmountsVisibility` (EC-1049): con `staleTime` infinito una
 * RESPUESTA no se vuelve a pedir en la sesión, pero un FALLO no se queda: al
 * montar la pantalla otra vez, la consulta sin datos se vuelve a pedir
 * (`retryOnMount`). Cada `QueryObserver` suscrito es un montaje del hook.
 */

// Mismas opciones por defecto que `src/app/Provider.tsx`, sin reintentos para
// que la prueba no espere el backoff.
const newClient = () =>
  new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 15 * 60 * 1000, refetchOnWindowFocus: false } },
  });

/** Monta un observador, espera a que su consulta termine y lo desmonta. */
const mountUntilSettled = (client: QueryClient, queryFn: () => Promise<boolean>) =>
  new Promise<void>((resolve) => {
    const observer = new QueryObserver(client, {
      queryKey: pedidoAmountsVisibilityQueryKey("7"),
      queryFn,
      ...PEDIDO_AMOUNTS_VISIBILITY_CACHE_OPTIONS,
    });
    const unsubscribe = observer.subscribe((result) => {
      if (result.fetchStatus === "idle" && result.status !== "pending") {
        unsubscribe();
        resolve();
      }
    });
    // Ya en caché y fresca: no consulta y no notifica un cambio.
    const current = observer.getCurrentResult();
    if (current.fetchStatus === "idle" && current.status !== "pending") {
      unsubscribe();
      resolve();
    }
  });

test.describe("caché de puede_ver_importes de Compras", () => {
  test("un fallo se vuelve a pedir al montar otra vez", async () => {
    const client = newClient();
    let calls = 0;
    const queryFn = async () => {
      calls += 1;
      if (calls === 1) throw new Error("500");
      return true;
    };

    await mountUntilSettled(client, queryFn);
    expect(calls).toBe(1);
    expect(client.getQueryState(pedidoAmountsVisibilityQueryKey("7"))?.status).toBe("error");

    await mountUntilSettled(client, queryFn);
    expect(calls).toBe(2);
    expect(client.getQueryData(pedidoAmountsVisibilityQueryKey("7"))).toBe(true);
  });

  test("una respuesta no se vuelve a pedir al montar otra vez", async () => {
    const client = newClient();
    let calls = 0;
    const queryFn = async () => {
      calls += 1;
      return false;
    };

    await mountUntilSettled(client, queryFn);
    await mountUntilSettled(client, queryFn);
    expect(calls).toBe(1);
    expect(client.getQueryData(pedidoAmountsVisibilityQueryKey("7"))).toBe(false);
  });
});
