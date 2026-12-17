import { expect, test } from "@playwright/test";
import { MutationObserver, QueryClient, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import toast from "react-hot-toast";
import { updateCriticalPathMutationOptions } from "@/src/features/production-order-critical-path/hooks/useUpdateProductionOrderCriticalPath";
import {
  CRITICAL_PATH_NOT_FOUND_MESSAGE,
  handleCriticalPathWriteError,
} from "@/src/features/production-order-critical-path/hooks/criticalPathErrorMessages";
import { productionOrderCriticalPathKey } from "@/src/features/production-order-critical-path/hooks/useProductionOrderCriticalPath";

/**
 * EC-1131: guardar la ruta crítica puede pasar la OP de Pendiente a Preparación
 * (EC-1130) y la respuesta no trae el estatus, así que la mutación invalida todo
 * lo que lo muestra. Un 404 (OP dada de baja con el diálogo abierto) se trata
 * como el 409. Sin React: la mutación corre con un `MutationObserver` sobre un
 * `QueryClient` real, con la petición (`v1_api.patch`) y los toasts sustituidos.
 */

const OP_ID = 110;

const httpError = (status: number, data: unknown): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  const response = { status, statusText: "", headers: {}, config, data } as AxiosResponse;
  return new AxiosError("Request failed", "ERR_BAD_REQUEST", config, undefined, response);
};

interface Run {
  invalidated: QueryKey[];
  toasts: { kind: "success" | "error"; message: string }[];
  queryClient: QueryClient;
}

const runPatch = async (respond: () => unknown): Promise<Run> => {
  const queryClient = new QueryClient();
  const run: Run = { invalidated: [], toasts: [], queryClient };
  const { v1_api } = await import("@/src/api/v1.api");
  const originalPatch = v1_api.patch;
  const originalSuccess = toast.success;
  const originalError = toast.error;
  const originalConsoleError = console.error;
  v1_api.patch = (async (url: string) => {
    if (!url.includes(`/produccion/orden-produccion/${OP_ID}/ruta-critica/`)) {
      throw new Error(`PATCH inesperado en la prueba: ${url}`);
    }
    return { data: respond() };
  }) as typeof v1_api.patch;
  toast.success = ((message: string) => {
    run.toasts.push({ kind: "success", message });
    return "";
  }) as typeof toast.success;
  toast.error = ((message: string) => {
    run.toasts.push({ kind: "error", message });
    return "";
  }) as typeof toast.error;
  console.error = () => undefined;

  const originalInvalidate = queryClient.invalidateQueries.bind(queryClient);
  queryClient.invalidateQueries = ((filters?: { queryKey?: QueryKey }) => {
    if (filters?.queryKey) run.invalidated.push(filters.queryKey);
    return originalInvalidate(filters);
  }) as typeof queryClient.invalidateQueries;

  try {
    const observer = new MutationObserver(queryClient, updateCriticalPathMutationOptions(queryClient));
    await observer.mutate({ opId: OP_ID, body: { fecha_trazo: "2026-12-17" } }).catch(() => undefined);
  } finally {
    v1_api.patch = originalPatch;
    toast.success = originalSuccess;
    toast.error = originalError;
    console.error = originalConsoleError;
  }
  return run;
};

const fail = (status: number, data: unknown) => () => {
  throw httpError(status, data);
};

test.describe("updateCriticalPathMutationOptions (EC-1131)", () => {
  test("al guardar invalida la OP, sus indicadores, el avance de pedidos, las pre-órdenes y los pedidos especiales", async () => {
    const saved = { fecha_trazo: "2026-12-17", updated_at: "2026-12-17T14:16:00-06:00" };
    const run = await runPatch(() => saved);

    expect(run.queryClient.getQueryData(productionOrderCriticalPathKey(OP_ID))).toEqual(saved);
    expect(run.invalidated).toEqual(
      expect.arrayContaining([
        ["production-order-status", OP_ID],
        ["production-orders"],
        ["production-order-onboarding", OP_ID],
        ["production-order-kpis"],
        ["pedido-detail"],
        ["pedido-trazabilidad"],
        ["pre-orders"],
        ["special-orders"],
      ]),
    );
    expect(run.toasts).toEqual([{ kind: "success", message: "Ruta crítica actualizada" }]);
  });

  test("un 404 muestra el msg del backend e invalida el listado y el detalle de la OP", async () => {
    const run = await runPatch(fail(404, { msg: "Orden de producción no encontrada" }));

    expect(run.invalidated).toEqual([["production-orders"], ["production-order-onboarding", OP_ID]]);
    expect(run.toasts).toEqual([{ kind: "error", message: "Orden de producción no encontrada" }]);
  });

  test("un 400 no invalida nada", async () => {
    const run = await runPatch(fail(400, { permiso: "Acción disponible solo para producción." }));

    expect(run.invalidated).toEqual([]);
    expect(run.toasts).toEqual([{ kind: "error", message: "Acción disponible solo para producción." }]);
  });
});

test.describe("handleCriticalPathWriteError: 404", () => {
  test("devuelve el msg del backend", () => {
    expect(handleCriticalPathWriteError(httpError(404, { msg: "Orden de producción no encontrada" }), "x")).toBe(
      "Orden de producción no encontrada",
    );
  });

  test("sin msg (404 de DRF) usa el mensaje propio", () => {
    expect(handleCriticalPathWriteError(httpError(404, { detail: "No encontrado." }), "x")).toBe(
      CRITICAL_PATH_NOT_FOUND_MESSAGE,
    );
  });
});
