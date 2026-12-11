"use client";

import { useState } from "react";
import { quantityIssue } from "@/src/utils/quantityInput";
import type { RefObject } from "react";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { useStaleDataReload } from "@/src/hooks/useStaleDataReload";
import type { Invoice } from "../interfaces/invoice.interface";
import type { InvoiceOnboardingData } from "../interfaces/invoice-onboarding.interface";
import { invoiceOnboardingPayloadSchema } from "../schemas/invoice-onboarding.schema";
import { estimateInvoice } from "../utils/invoiceEstimate";
import { useInvoiceOnboarding } from "./useInvoiceOnboarding";
import {
  parseCreateInvoiceError,
  useCreateInvoiceFromOnboarding,
  type InvoicePendingCreate,
} from "./useCreateInvoiceFromOnboarding";

/** Piezas capturadas por `pedido_detalle_talla`. "" = la talla no entra en esta factura. */
type QuantityMap = Map<number, string>;

/**
 * Ajusta lo capturado a datos frescos: una talla que dejó de ser facturable se
 * vacía y una cantidad por encima de su nuevo pendiente se recorta. Así la tabla
 * nunca muestra piezas que el servidor ya no aceptaría.
 */
const clampToPending = (quantities: QuantityMap, data: InvoiceOnboardingData): QuantityMap => {
  const next: QuantityMap = new Map();
  for (const talla of data.tallas) {
    const raw = quantities.get(talla.pedido_detalle_talla);
    if (!raw || !talla.facturable) continue;
    const value = Math.min(Number.parseInt(raw, 10) || 0, talla.cantidad_pendiente);
    if (value > 0) next.set(talla.pedido_detalle_talla, String(value));
  }
  return next;
};

/**
 * Estado del Paso 2 de "Nueva Factura": piezas por talla, estimación, envío y
 * resultado. Precedente: `usePickingStep2Form` (cantidades por talla con techo
 * en lo pendiente, recarga ante datos desactualizados).
 *
 * `submitLockRef` es el candado del envío y es del diálogo: se toma de forma
 * SÍNCRONA al enviar (`runWithSubmitLock`) y se suelta cuando el POST termina,
 * así que un doble clic no manda dos facturas —el `isPending` de la mutación
 * llega un render tarde— y el diálogo no se cierra a media petición.
 */
export function useInvoiceOnboardingStep2(
  pedidoId: number,
  submitLockRef: RefObject<boolean>,
  /** El alta pendiente de `InvoiceList` (`useInvoicePendingCreate`, EC-1082). */
  pendingCreate: InvoicePendingCreate,
) {
  // Primero el estado de la recarga tras datos viejos: mientras viaja o si
  // falló, la consulta calla su toast (el aviso ámbar ya lo dice).
  const staleReloadState = useStaleDataReload();
  const onboarding = useInvoiceOnboarding(pedidoId, {
    silent: staleReloadState.silenceDataToast,
  });
  const { data } = onboarding;
  const { mutateAsync, isPending } = useCreateInvoiceFromOnboarding();
  // Recarga tras el `400` de pendientes: bloquea el envío hasta leer los datos
  // nuevos y no dice que se actualizaron si la lectura falló.
  const staleReload = staleReloadState.track(onboarding.refetch, onboarding.dataUpdatedAt);

  const [quantities, setQuantities] = useState<QuantityMap>(new Map());
  const [errorMessages, setErrorMessages] = useState<string[]>([]);
  const [createdInvoice, setCreatedInvoice] = useState<Invoice | null>(null);

  // Cada carga NUEVA del onboarding (refetch tras un 400 de pendientes) recorta
  // lo capturado a los pendientes frescos. Patrón "ajustar estado al cambiar
  // una prop" de React: se compara contra la última respuesta vista.
  const [seenData, setSeenData] = useState<InvoiceOnboardingData | undefined>(data);
  if (data !== seenData) {
    setSeenData(data);
    if (data) setQuantities((prev) => clampToPending(prev, data));
  }

  const tallas = data?.tallas ?? [];
  const facturables = tallas.filter((talla) => talla.facturable);
  const hasPending = (data?.total_piezas_pendientes ?? 0) > 0 && facturables.length > 0;

  const numericQuantities = new Map<number, number>();
  for (const [id, raw] of quantities) {
    const value = Number.parseInt(raw, 10);
    if (value > 0) numericQuantities.set(id, value);
  }
  const estimate = estimateInvoice(tallas, numericQuantities, data?.porcentaje_impuesto ?? 0);

  // Tallas con una cantidad inválida (EC-1087): un decimal ("1.5") o más piezas
  // que su pendiente. El campo ya no las corrige en silencio: las muestra con su
  // aviso y aquí se bloquea el envío hasta corregirlas, para no facturar las
  // demás tallas omitiendo esa. Mismo techo que pinta `InvoiceTallaLinesTable`.
  const hasInvalidQuantity = tallas.some(
    (talla) =>
      quantityIssue(quantities.get(talla.pedido_detalle_talla) ?? "", {
        decimalPlaces: 0,
        max: talla.facturable ? talla.cantidad_pendiente : 0,
      }) !== null,
  );

  const setQuantity = (pedidoDetalleTallaId: number, value: string) => {
    setErrorMessages([]);
    setQuantities((prev) => {
      const next = new Map(prev);
      if (value === "") next.delete(pedidoDetalleTallaId);
      else next.set(pedidoDetalleTallaId, value);
      return next;
    });
  };

  /** "Llenar todo lo pendiente": cada talla facturable a su pendiente. El usuario aún confirma. */
  const fillAllPending = () => {
    setErrorMessages([]);
    setQuantities(
      new Map(
        facturables.map((talla) => [talla.pedido_detalle_talla, String(talla.cantidad_pendiente)]),
      ),
    );
  };

  const clearAll = () => {
    setErrorMessages([]);
    setQuantities(new Map());
  };

  /** Reparte un error del alta (o de su reenvío) en el aviso del paso. */
  const showCreateError = (error: unknown) => {
    const { messages, isStalePending, unconfirmed } = parseCreateInvoiceError(error);
    // Sin respuesta lo explica el aviso del envío pendiente (`PendingCreateNotice`).
    setErrorMessages(unconfirmed ? [] : messages);
    if (isStalePending) {
      // Otra factura tomó esas piezas: se recargan los pendientes (lo
      // capturado se recorta a ellos) y se deja reintentar. El aviso dice
      // que se actualizaron solo cuando la lectura nueva llega.
      void staleReload.reload();
    }
  };

  const submitUnlocked = async () => {
    if (!data || onboarding.isFetching || staleReload.isBlocking || pendingCreate.isBlocked || hasInvalidQuantity) return;
    staleReload.clear();
    const parsed = invoiceOnboardingPayloadSchema.safeParse({
      pedido: data.pedido,
      factura_detalles: Array.from(numericQuantities, ([pedido_detalle_talla, cantidad]) => ({
        pedido_detalle_talla,
        cantidad,
      })),
    });
    if (!parsed.success) {
      setErrorMessages([parsed.error.issues[0]?.message ?? "Revisa las piezas capturadas"]);
      return;
    }

    // La clave y el cuerpo se fijan AQUÍ, una sola vez: un reintento manda
    // exactamente los mismos bytes. Con un envío pendiente no hay otro.
    const submission = pendingCreate.begin(parsed.data, null);
    if (!submission) return;
    try {
      const invoice = await mutateAsync(submission);
      pendingCreate.clear();
      setErrorMessages([]);
      setCreatedInvoice(invoice);
    } catch (error) {
      showCreateError(error);
      // Sin respuesta, el envío queda pendiente; cualquier otro error no
      // consumió la clave y el siguiente envío lleva una nueva.
      if (isCreateOutcomeUnknown(error)) pendingCreate.markLost();
      else pendingCreate.clear();
    }
  };

  /** «Reintentar envío» desde el Paso 2: un error definitivo va al aviso del paso. */
  const retryPendingCreate = () => void pendingCreate.retry({ onFailed: showCreateError });

  /** Envía bajo el candado: el segundo clic o Enter con un envío en curso no hace nada. */
  const submit = () => {
    void runWithSubmitLock(submitLockRef, submitUnlocked);
  };

  return {
    onboarding,
    data,
    tallas,
    hasPending,
    facturablesCount: facturables.length,
    quantities,
    setQuantity,
    fillAllPending,
    clearAll,
    estimate,
    // Mientras se recargan los pendientes (p. ej. tras un 400 de piezas ya
    // tomadas) no se envía: las cantidades aún no se recortan a los nuevos.
    // Tampoco si esa recarga falló: se capturaría contra pendientes viejos.
    canSubmit:
      estimate.piezas > 0 &&
      !hasInvalidQuantity &&
      !isPending &&
      !onboarding.isFetching &&
      !staleReload.isBlocking &&
      !pendingCreate.isBlocked,
    submit,
    isPending,
    errorMessages,
    reloadState: staleReload.reloadState,
    reloadData: staleReload.reload,
    dismissReloadNotice: staleReload.clear,
    createdInvoice,
    isBlocked: pendingCreate.isBlocked,
    retryPendingCreate,
  };
}
