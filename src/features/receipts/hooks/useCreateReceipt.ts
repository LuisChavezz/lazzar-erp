import type { RefObject } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  usePendingCreate,
  type CreateSubmission,
  type PendingCreate,
  type PendingCreateConfig,
} from "@/src/hooks/usePendingCreate";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { pendingCreateUnconfirmedMessage } from "@/src/utils/pendingCreateOutcome";
import { createReceipt } from "../services/actions";
import type { ReceiptCreatePayload } from "../interfaces/receipt-onboarding.interface";
import toast from "react-hot-toast";
import { toastDrfError } from "@/src/utils/toastDrfError";
import { INVENTORY_PIPELINE_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { EMBROIDERY_ORDER_DETAIL_KEY } from "@/src/features/embroidery/hooks/useEmbroideryOrderDetail";
import { REFLECTIVE_ORDER_DETAIL_KEY } from "@/src/features/reflective-orders/hooks/useReflectiveOrderDetail";
import { productionOrderOnboardingKey } from "@/src/features/production-orders/hooks/useProductionOrderOnboarding";
import { PURCHASE_ORDER_RECEIPTS_KEY } from "@/src/features/purchase-order-receipts/hooks/usePurchaseOrderReceiptsTable";
import {
  isReceiptSourceRejection,
  receiptLineErrors,
  receiptPayloadLineIds,
} from "../utils/receiptErrors";
import { QUALITY_INSPECTION_ONBOARDING_KEY } from "@/src/features/quality-inspections/hooks/useQualityInspectionOnboarding";
import { RFID_RECONCILIATIONS_KEY } from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import { reconciliationLinkRejection } from "../utils/receiptReconciliationLink";
import { invalidatePreOrderSync } from "@/src/features/pre-orders/hooks/invalidatePreOrderSync";

/**
 * Llave fija: el formulario la consulta de forma síncrona (`useMutationLock`)
 * antes de llamar a `mutate`, así un doble clic no manda dos altas (EC-1087).
 * El reenvío de `useReceiptPendingCreate` comparte la llave, así que el
 * candado también lo cubre.
 */
export const CREATE_RECEIPT_MUTATION_KEY = ["create-receipt"] as const;

/**
 * Lo que mueve una recepción. `payload` es el cuerpo ENVIADO: dice si fue de
 * OC, OP o SM y si llevaba renglones. Sin respuesta (o tras el reenvío) se
 * relee lo mismo, porque la recepción pudo haberse registrado.
 */
export const refreshAfterReceipt = (queryClient: QueryClient, payload: ReceiptCreatePayload) => {
  queryClient.invalidateQueries({ queryKey: ["receipts"] });
  queryClient.invalidateQueries({ queryKey: PURCHASE_ORDER_RECEIPTS_KEY });
  queryClient.invalidateQueries({ queryKey: ["receipt-onboarding-data"] });
  // La recepción de OC/OP queda en Calidad: su bandeja la lista.
  queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTION_ONBOARDING_KEY });
  // Encuadres RFID (EC-985): el ligado ya tiene recepción y deja de
  // ofrecerse, y el "ya recibido" de los de esa orden cambia.
  queryClient.invalidateQueries({ queryKey: RFID_RECONCILIATIONS_KEY });

  const { recepcion } = payload;
  // La recepción NO toca existencias ni movimientos (eso pasa en Calidad);
  // solo el pipeline, que resta lo recibido de lo pendiente de OC/OP
  // (`reporte-existencias-produccion-compras`). Sin renglones (SM de OB/OR)
  // no cambia nada ahí.
  if (payload.detalle.length > 0) {
    queryClient.invalidateQueries({ queryKey: INVENTORY_PIPELINE_QUERY_KEY });
  }
  if ("orden_compra" in recepcion) {
    // La recepción cambia el estatus de la OC (parcial/recibida): listado,
    // detalle e historial por proveedor cuelgan de este prefijo.
    queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    // Si la OC tiene necesidades de pre-órdenes, el backend reparte lo recibido
    // y recalcula sus pre-órdenes (`repartir_recepcion_oc`); la respuesta no
    // dice si las tenía (EC-1139).
    void invalidatePreOrderSync(queryClient);
  }
  if ("orden_produccion" in recepcion) {
    // El estatus de la OP (y su detalle) se mueve con lo recibido.
    queryClient.invalidateQueries({ queryKey: ["production-orders"] });
    queryClient.invalidateQueries({
      queryKey: productionOrderOnboardingKey(recepcion.orden_produccion),
    });
  }
  if ("salida_maquila" in recepcion && recepcion.salida_maquila !== undefined) {
    // EC-912/EC-919: la SM avanza (Recibida al completarse o al cerrarla;
    // si no, sigue Enviada con menos pendiente) —listado, detalle y las
    // secciones SM de la OP/OB/OR cuelgan de este prefijo— y cada
    // recepción crea su factura de maquila en Borrador para CxP.
    queryClient.invalidateQueries({ queryKey: ["salidas-maquila"] });
    queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });
    if (!("orden_produccion" in recepcion)) {
      // SM de OB/OR: el onboarding no dice cuál orden; se refrescan los
      // detalles de OB/OR que estén abiertos.
      queryClient.invalidateQueries({ queryKey: EMBROIDERY_ORDER_DETAIL_KEY });
      queryClient.invalidateQueries({ queryKey: REFLECTIVE_ORDER_DETAIL_KEY });
    }
  }
};

/**
 * Avisa del error de un alta de recepción (del primer envío o de su reenvío).
 * El rechazo del origen (`isReceiptSourceRejection`) llega como lista bajo su
 * llave de la raíz y va al toast con `firstNestedDrfMessage`. Los errores por
 * índice de renglón los pinta el formulario (`useReceiptForm`); solo si queda
 * alguno sin ubicar hay toast (EC-919). Sin respuesta, la recepción pudo
 * registrarse: lo dice en español y remite a «Reintentar envío».
 */
const reportReceiptCreateError = (queryClient: QueryClient, error: unknown, payload: ReceiptCreatePayload) => {
  if (isCreateOutcomeUnknown(error)) {
    toast.error(pendingCreateUnconfirmedMessage(error, "recepción"));
    refreshAfterReceipt(queryClient, payload);
    return;
  }
  // El rechazo del encuadre se muestra en su bloque del formulario (EC-985).
  if (reconciliationLinkRejection(error)) return;
  if (!receiptLineErrors(error, receiptPayloadLineIds(payload)).completo) {
    toastDrfError(error, "Error al registrar la recepción");
  }
  // La OC, OP o SM pudo recibirse o cancelarse en otra parte: el selector
  // vuelve a pedir las pendientes para que deje de ofrecerla (el
  // formulario regresa al paso 1, ver `useReceiptForm`).
  if (isReceiptSourceRejection(error)) {
    queryClient.invalidateQueries({ queryKey: ["receipt-onboarding-data"] });
  }
};

/** Lo que recibe la mutación: el envío (clave y cuerpo exactos) y el cuerpo, para leer su origen. */
export interface CreateReceiptVariables {
  submission: CreateSubmission;
  payload: ReceiptCreatePayload;
}

/** Primer envío del alta de recepción (ver `useReceiptPendingCreate`). */
export const useCreateReceipt = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: CREATE_RECEIPT_MUTATION_KEY,
    mutationFn: ({ submission }: CreateReceiptVariables) => createReceipt(submission),
    onSuccess: (_data, { payload }) => {
      refreshAfterReceipt(queryClient, payload);
      toast.success("Recepción registrada correctamente");
    },
    onError: (error, { payload }) => reportReceiptCreateError(queryClient, error, payload),
  });
};

/**
 * Lo que guarda el envío pendiente: el cuerpo enviado y la orden de la que salió
 * (`candidateKey`), para no repartir su rechazo en el formulario de otra orden
 * (el diálogo se pudo cerrar y reabrir con otra).
 */
export interface ReceiptPendingMeta {
  payload: ReceiptCreatePayload;
  source: string;
}

/** El formulario montado: su orden (`candidateKey`) y su reparto de errores. */
export interface ReceiptRetryTarget {
  source: string;
  apply: (error: unknown, payload: ReceiptCreatePayload) => void;
}

/**
 * El `refresh` del envío pendiente. `usePendingCreate` no le pasa el cuerpo, así
 * que no sabe el origen: se relee todo lo que puede mover una recepción, sea de
 * OC, OP o SM, incluidas las pre-órdenes y necesidades que mueve una de OC
 * (EC-1139).
 */
export const refreshAfterPendingReceipt = (queryClient: QueryClient) => {
  for (const queryKey of [
    ["receipts"],
    PURCHASE_ORDER_RECEIPTS_KEY,
    ["receipt-onboarding-data"],
    QUALITY_INSPECTION_ONBOARDING_KEY,
    RFID_RECONCILIATIONS_KEY,
    INVENTORY_PIPELINE_QUERY_KEY,
    ["purchase-orders"],
    ["production-orders"],
    ["salidas-maquila"],
    ["facturas-proveedor"],
  ]) {
    queryClient.invalidateQueries({ queryKey });
  }
  void invalidatePreOrderSync(queryClient);
};

/** Opciones de `useReceiptPendingCreate`. */
export interface ReceiptPendingCreateOptions {
  onDone?: () => void;
  /** Lo registra `ReceiptForm` mientras está montado. */
  retryTargetRef?: RefObject<ReceiptRetryTarget | null>;
}

/** La configuración de `usePendingCreate` del alta de recepción (ver `useReceiptPendingCreate`). */
export const receiptPendingCreateConfig = (
  queryClient: QueryClient,
  { onDone, retryTargetRef }: ReceiptPendingCreateOptions = {},
): PendingCreateConfig<unknown, ReceiptPendingMeta> => ({
  mutationKey: CREATE_RECEIPT_MUTATION_KEY,
  documento: "recepción",
  send: createReceipt,
  // `refresh` no recibe el cuerpo (ver `refreshAfterPendingReceipt`).
  refresh: () => refreshAfterPendingReceipt(queryClient),
  // `usePendingCreate` no llama a `refresh` cuando el reenvío responde `201`:
  // se relee aquí, como el alta de calidad (EC-1139).
  onCreated: () => {
    refreshAfterPendingReceipt(queryClient);
    toast.success("Recepción registrada correctamente");
  },
  // Un rechazo del reenvío (un `400`: la clave no se consumió). Con el
  // formulario de ESA orden montado, como el alta normal: el aviso que toque
  // (sin toast para el encuadre ni para renglones ya ubicados) y el reparto en
  // el formulario. Si no (otra orden, o el paso 1), solo el toast con el
  // texto del backend, para que el error nunca quede invisible.
  onFailed: (error, { payload, source }) => {
    const target = retryTargetRef?.current;
    if (target && target.source === source) {
      reportReceiptCreateError(queryClient, error, payload);
      target.apply(error, payload);
      return;
    }
    toastDrfError(error, "Error al registrar la recepción");
    if (isReceiptSourceRejection(error)) {
      queryClient.invalidateQueries({ queryKey: ["receipt-onboarding-data"] });
    }
  },
  onDone,
});

/**
 * La recepción PENDIENTE (EC-1098, `usePendingCreate`): vive en `ReceiptView`,
 * fuera del diálogo, así que cerrarlo y volver a abrirlo no la borra.
 * "Reintentar envío" reenvía el mismo cuerpo con la misma clave y responde la
 * recepción ya creada (`200`, como el alta); si quedó registrada, `onDone`
 * cierra el diálogo.
 */
export const useReceiptPendingCreate =(options: ReceiptPendingCreateOptions = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate(receiptPendingCreateConfig(queryClient, options));
};

export type ReceiptPendingCreate = PendingCreate<unknown, ReceiptPendingMeta>;
