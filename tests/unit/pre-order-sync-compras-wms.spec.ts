import { expect, test } from "@playwright/test";
import { MutationObserver, QueryClient, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import toast from "react-hot-toast";
import { cancelPurchaseOrderMutationOptions } from "@/src/features/purchase-orders/hooks/useCancelPurchaseOrder";
import { closePurchaseOrderBalanceMutationOptions } from "@/src/features/purchase-orders/hooks/useClosePurchaseOrderBalance";
import { confirmPurchaseOrderMutationOptions } from "@/src/features/purchase-orders/hooks/useConfirmPurchaseOrder";
import { invalidateAfterCancel } from "@/src/features/receipts/hooks/useCancelReceipt";
import {
  receiptPendingCreateConfig,
  refreshAfterPendingReceipt,
  refreshAfterReceipt,
} from "@/src/features/receipts/hooks/useCreateReceipt";
import type { ReceiptCreatePayload } from "@/src/features/receipts/interfaces/receipt-onboarding.interface";
import {
  refreshAfterPendingQualityInspection,
  refreshAfterQualityInspection,
  refreshAfterQualityRevert,
} from "@/src/features/quality-inspections/utils/qualityCacheUpdates";
import {
  refreshAfterSupplierReturnChange,
  supplierReturnCancelAction,
} from "@/src/features/supplier-returns/utils/supplierReturnActions";
import { reportQualityCreateError } from "@/src/features/quality-inspections/hooks/useCreateQualityInspection";
import type { CreateQualityInspectionPayload } from "@/src/features/quality-inspections/interfaces/quality-inspection.interface";

/**
 * Pruebas unitarias de EC-1139: las mutaciones de Compras y WMS que recalculan
 * pre-órdenes en el backend (cancelar OC, alta y cancelación de recepción,
 * calidad y su reversa) invalidan con `invalidatePreOrderSync`; confirmar la OC
 * solo relee `["pre-orders"]` (su historial). Sin React: las funciones de
 * refresco se llaman directo y las mutaciones de OC corren con un
 * `MutationObserver` sobre un `QueryClient` real, con `v1_api.post` y los
 * toasts sustituidos. Corren con `npm run test:unit`.
 */

const PRE_ORDER_SYNC_KEYS: QueryKey[] = [
  ["pre-orders"],
  ["pre-order-disponibilidad"],
  ["purchase-needs"],
];

const OC_ID = 77;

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

const expectPreOrderSync = (invalidated: QueryKey[]) => {
  expect(invalidated).toEqual(expect.arrayContaining(PRE_ORDER_SYNC_KEYS));
};

const expectNoPreOrderKeys = (invalidated: QueryKey[]) => {
  for (const key of PRE_ORDER_SYNC_KEYS) expect(invalidated).not.toContainEqual(key);
};

/**
 * Ejecuta UNA mutación de OC: `mutate` crea su `MutationObserver` y la lanza;
 * `respond` devuelve el cuerpo de la respuesta o lanza.
 */
const runPurchaseOrderMutation = async (
  mutate: (queryClient: QueryClient) => Promise<unknown>,
  expectedUrl: string,
  respond: () => unknown,
) => {
  const { queryClient, invalidated } = recordingClient();
  const { v1_api } = await import("@/src/api/v1.api");
  const originalPost = v1_api.post;
  const originalSuccess = toast.success;
  const originalError = toast.error;
  v1_api.post = (async (url: string) => {
    if (!url.includes(expectedUrl)) throw new Error(`POST inesperado en la prueba: ${url}`);
    return { data: respond() };
  }) as typeof v1_api.post;
  toast.success = (() => "") as typeof toast.success;
  toast.error = (() => "") as typeof toast.error;
  try {
    await mutate(queryClient).catch(() => undefined);
  } finally {
    v1_api.post = originalPost;
    toast.success = originalSuccess;
    toast.error = originalError;
  }
  return invalidated;
};

const receiptPayload = (recepcion: Record<string, unknown>, detalle: unknown[] = [{}]) =>
  ({ recepcion, detalle }) as unknown as ReceiptCreatePayload;

test.describe("cerrar el saldo de la OC (EC-1163)", () => {
  const close = (respond: () => unknown) =>
    runPurchaseOrderMutation(
      (queryClient) =>
        new MutationObserver(queryClient, closePurchaseOrderBalanceMutationOptions(queryClient)).mutate({
          id: OC_ID,
          motivo: "Prueba",
        }),
      `/compras/ordenes/${OC_ID}/cerrar-saldo/`,
      respond,
    );

  test("éxito: invalida pre-órdenes, disponibilidad y necesidades", async () => {
    const invalidated = await close(() => ({ id: OC_ID, estatus: 5, estatus_label: "Recibida", saldo_cerrado: true }));
    expectPreOrderSync(invalidated);
    expect(invalidated).toEqual(
      expect.arrayContaining([["purchase-order-onboarding"], ["receipt-onboarding-data"], ["purchase-orders"]]),
    );
  });

  test("400 de `estatus` (la OC ya cambió en otra parte): también las relee", async () => {
    const invalidated = await close(() => {
      throw httpError(400, { estatus: "Solo se cierra el saldo de una OC parcialmente recibida." });
    });
    expect(invalidated).toEqual([...PRE_ORDER_SYNC_KEYS, ["purchase-orders"]]);
  });

  test("otro rechazo (`recepciones`): solo relee las órdenes", async () => {
    const invalidated = await close(() => {
      throw httpError(400, { recepciones: "La OC tiene material en cuarentena." });
    });
    expect(invalidated).toEqual([["purchase-orders"]]);
  });
});

test.describe("devolución a proveedor (EC-1163)", () => {
  test("registrarla o cancelarla relee la orden, lo recibible, las necesidades y las pre-órdenes", () => {
    // El alta llama a `refreshAfterSupplierReturnChange`; la cancelación, a su `refresh`.
    for (const refresh of [
      refreshAfterSupplierReturnChange,
      supplierReturnCancelAction({ id: 3, folio: "DP-3" }).refresh!,
    ]) {
      const { queryClient, invalidated } = recordingClient();
      refresh(queryClient);
      expectPreOrderSync(invalidated);
      expect(invalidated).toEqual(
        expect.arrayContaining([
          ["purchase-orders"],
          ["production-orders"],
          ["receipt-onboarding-data"],
          ["purchase-order-receipts", "kpis"],
          ["inventory-pipeline"],
          ["stock-digital"],
          // Las de antes siguen ahí.
          ["supplier-returns"],
          ["quality-inspections"],
        ]),
      );
    }
  });
});

test.describe("cancelar OC (EC-1139)", () => {
  test("éxito: invalida pre-órdenes, disponibilidad y necesidades", async () => {
    const invalidated = await runPurchaseOrderMutation(
      (queryClient) =>
        new MutationObserver(queryClient, cancelPurchaseOrderMutationOptions(queryClient)).mutate({
          id: OC_ID,
          payload: { motivo_cancelacion: "Prueba" },
        }),
      `/compras/ordenes/${OC_ID}/cancelar/`,
      () => ({ id: OC_ID, estatus: 6, estatus_label: "Cancelada", motivo_cancelacion: "Prueba" }),
    );
    expectPreOrderSync(invalidated);
    // Las invalidaciones de antes siguen ahí.
    expect(invalidated).toEqual(
      expect.arrayContaining([["purchase-order-onboarding"], ["receipt-onboarding-data"], ["purchase-orders"]]),
    );
  });

  test("400 de `estatus` (la OC ya cambió en otra parte): también relee pre-órdenes y necesidades", async () => {
    const invalidated = await runPurchaseOrderMutation(
      (queryClient) =>
        new MutationObserver(queryClient, cancelPurchaseOrderMutationOptions(queryClient)).mutate({
          id: OC_ID,
          payload: { motivo_cancelacion: "Prueba" },
        }),
      `/compras/ordenes/${OC_ID}/cancelar/`,
      () => {
        throw httpError(400, { estatus: "La orden ya no puede cancelarse." });
      },
    );
    expect(invalidated).toEqual([...PRE_ORDER_SYNC_KEYS, ["purchase-orders"]]);
  });

  test("otro rechazo (motivo): no toca pre-órdenes ni necesidades", async () => {
    const invalidated = await runPurchaseOrderMutation(
      (queryClient) =>
        new MutationObserver(queryClient, cancelPurchaseOrderMutationOptions(queryClient)).mutate({
          id: OC_ID,
          payload: { motivo_cancelacion: "" },
        }),
      `/compras/ordenes/${OC_ID}/cancelar/`,
      () => {
        throw httpError(400, { motivo_cancelacion: "El motivo de cancelación es requerido." });
      },
    );
    expect(invalidated).toEqual([["purchase-orders"]]);
  });
});

test.describe("confirmar OC (EC-1139)", () => {
  test("éxito: solo `[\"pre-orders\"]`, sin necesidades ni disponibilidad", async () => {
    const invalidated = await runPurchaseOrderMutation(
      (queryClient) =>
        new MutationObserver(queryClient, confirmPurchaseOrderMutationOptions(queryClient)).mutate(OC_ID),
      `/compras/ordenes/${OC_ID}/aceptar/`,
      () => ({ orden_compra: { id: OC_ID, estatus: 3, folio: "OC-77" } }),
    );
    expect(invalidated).toContainEqual(["pre-orders"]);
    expect(invalidated).not.toContainEqual(["purchase-needs"]);
    expect(invalidated).not.toContainEqual(["pre-order-disponibilidad"]);
  });

  test("rechazo: no toca pre-órdenes", async () => {
    const invalidated = await runPurchaseOrderMutation(
      (queryClient) =>
        new MutationObserver(queryClient, confirmPurchaseOrderMutationOptions(queryClient)).mutate(OC_ID),
      `/compras/ordenes/${OC_ID}/aceptar/`,
      () => {
        throw httpError(400, { estatus: "La orden ya no puede aceptarse." });
      },
    );
    expect(invalidated).toEqual([["purchase-orders"]]);
  });
});

test.describe("alta de recepción (EC-1139)", () => {
  test("de OC: invalida pre-órdenes y necesidades", () => {
    const { queryClient, invalidated } = recordingClient();
    refreshAfterReceipt(queryClient, receiptPayload({ orden_compra: OC_ID }));
    expectPreOrderSync(invalidated);
    expect(invalidated).toContainEqual(["purchase-orders"]);
  });

  test("de OP: no toca pre-órdenes ni necesidades", () => {
    const { queryClient, invalidated } = recordingClient();
    refreshAfterReceipt(queryClient, receiptPayload({ orden_produccion: 12 }));
    expectNoPreOrderKeys(invalidated);
    expect(invalidated).toContainEqual(["production-orders"]);
  });

  test("de SM de OB/OR: no toca pre-órdenes ni necesidades", () => {
    const { queryClient, invalidated } = recordingClient();
    refreshAfterReceipt(queryClient, receiptPayload({ salida_maquila: 9 }, []));
    expectNoPreOrderKeys(invalidated);
    expect(invalidated).toContainEqual(["salidas-maquila"]);
  });

  test("envío pendiente: sin el cuerpo, siempre invalida pre-órdenes y necesidades", () => {
    const { queryClient, invalidated } = recordingClient();
    refreshAfterPendingReceipt(queryClient);
    expectPreOrderSync(invalidated);
    expect(invalidated).toEqual(expect.arrayContaining([["receipts"], ["purchase-orders"], ["production-orders"]]));
  });

  test("reenvío que responde 201: relee lo mismo que el refresco del envío pendiente", () => {
    const { queryClient, invalidated } = recordingClient();
    const originalSuccess = toast.success;
    const toasts: string[] = [];
    toast.success = ((message: string) => {
      toasts.push(message);
      return "";
    }) as typeof toast.success;
    try {
      receiptPendingCreateConfig(queryClient).onCreated({ id: 1 });
    } finally {
      toast.success = originalSuccess;
    }
    const expected = recordingClient();
    refreshAfterPendingReceipt(expected.queryClient);
    expect(invalidated).toEqual(expected.invalidated);
    expectPreOrderSync(invalidated);
    expect(toasts).toEqual(["Recepción registrada correctamente"]);
  });
});

test.describe("cancelar recepción (EC-1139)", () => {
  test("invalida pre-órdenes y necesidades además de lo de antes", () => {
    const { queryClient, invalidated } = recordingClient();
    invalidateAfterCancel(queryClient);
    expectPreOrderSync(invalidated);
    expect(invalidated).toEqual(
      expect.arrayContaining([["receipts"], ["purchase-orders"], ["quality-inspections"]]),
    );
  });
});

test.describe("calidad (EC-1139)", () => {
  test("alta: invalida pre-órdenes y necesidades", async () => {
    const { queryClient, invalidated } = recordingClient();
    await refreshAfterQualityInspection(queryClient, 0);
    expectPreOrderSync(invalidated);
  });

  test("envío pendiente: invalida pre-órdenes y necesidades", () => {
    const { queryClient, invalidated } = recordingClient();
    refreshAfterPendingQualityInspection(queryClient);
    expectPreOrderSync(invalidated);
  });

  test("reversa: invalida pre-órdenes y necesidades", () => {
    const { queryClient, invalidated } = recordingClient();
    refreshAfterQualityRevert(queryClient);
    expectPreOrderSync(invalidated);
    expect(invalidated).toContainEqual(["purchase-orders"]);
  });

  /** Un rechazo del alta por la ruta real (`reportQualityCreateError`), con el toast sustituido. */
  const reportQualityError = (data: unknown) => {
    const { queryClient, invalidated } = recordingClient();
    const originalError = toast.error;
    toast.error = (() => "") as typeof toast.error;
    try {
      const payload = { recepcion: 1234, inspector: 1, detalle: [] } as CreateQualityInspectionPayload;
      const parsed = reportQualityCreateError(queryClient, httpError(400, data), payload);
      return { parsed, invalidated };
    } finally {
      toast.error = originalError;
    }
  };

  test("alta rechazada porque la recepción ya no está en calidad: relee pre-órdenes y necesidades", () => {
    const { parsed, invalidated } = reportQualityError({ estatus: "La recepción no está en espera de calidad." });
    expect(parsed.stale).toBe(true);
    expectPreOrderSync(invalidated);
  });

  test("otro rechazo del alta: no toca pre-órdenes ni necesidades", () => {
    const { parsed, invalidated } = reportQualityError({ inspector: ["Este campo es requerido."] });
    expect(parsed.stale).toBe(false);
    expectNoPreOrderKeys(invalidated);
  });
});
