"use client";

import { FormSubmitButton, FormSecondaryButton } from "@/src/components/FormButtons";
import type {
  PurchaseOrderEncabezados,
  PurchaseOrderOnboardingData,
} from "../interfaces/purchase-order-onboarding.interface";
import {
  POST_PURCHASE_ORDER_MUTATION_KEY,
  usePostPurchaseOrder,
  type PurchaseOrderPendingCreate,
} from "../hooks/usePostPurchaseOrder";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import type { PurchaseOrderLinesState } from "../hooks/usePurchaseOrderLines";
import {
  buildPurchaseOrderCreatePayload,
  sentPurchaseOrderLines,
  type PurchaseOrderLineError,
} from "../utils/purchaseOrderCreate";
import { PurchaseOrderVariantLinesPicker } from "./PurchaseOrderVariantLinesPicker";
import { PurchaseOrderProductLinesList } from "./PurchaseOrderProductLinesList";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { onboardingMonedaCodigo } from "../utils/onboardingMonedaCodigo";

/** `id` del aviso del alta pendiente, para `aria-describedby` (lo pinta el step manager). */
export const PURCHASE_ORDER_PENDING_NOTE_ID = "purchase-order-pending-create-note";

interface PurchaseOrderOnboardingStep2Props {
  /** Captured encabezados from Step 1. */
  step1Data: PurchaseOrderEncabezados;
  onboardingData: PurchaseOrderOnboardingData | undefined;
  /**
   * Renglones elegidos. Viven en el step manager para que el Step 1 pueda
   * vaciarlos al cambiar el tipo de compra.
   */
  lines: PurchaseOrderLinesState;
  /**
   * El alta pendiente (`usePurchaseOrderPendingCreate`), de la vista: con una
   * respuesta perdida no se crea otra OC hasta "Reintentar envío".
   */
  pendingCreate: PurchaseOrderPendingCreate;
  /**
   * Id de esta captura (uno por montaje del asistente): viaja en el `meta` del
   * envío pendiente para repartir el rechazo de un reenvío solo aquí.
   */
  formId: string;
  /** Called after the order POST succeeds. This is the wizard's final step. */
  onSuccess?: () => void;
  /**
   * El backend rechazó campos del encabezado (400 por campo): el manager
   * regresa al Step 1 para mostrarlos bajo su campo.
   */
  onHeaderFieldErrors: (errors: PurchaseOrderHeaderFieldErrors) => void;
  /**
   * Errores de renglón del último rechazo (del alta o de su reenvío). Viven en
   * el manager para que el reenvío desde su aviso también los pinte.
   */
  lineErrors: PurchaseOrderLineError[];
  onLineErrors: (errors: PurchaseOrderLineError[]) => void;
  /** Vuelve al Step 1 (encabezado), conservando lo capturado. */
  onBack: () => void;
}

export function PurchaseOrderOnboardingStep2({
  step1Data,
  onboardingData,
  lines,
  pendingCreate,
  formId,
  onSuccess,
  onHeaderFieldErrors,
  lineErrors,
  onLineErrors,
  onBack,
}: PurchaseOrderOnboardingStep2Props) {
  // Código de la moneda elegida en el encabezado: prefijo de los precios
  // capturados (EC-606); sin moneda resuelta, sin prefijo.
  const monedaCodigo = onboardingMonedaCodigo(onboardingData, step1Data.orden_compra.moneda);

  // Producto terminado se compra por SKU (EC-657); materia prima, por producto.
  const isProductoTerminado = step1Data.orden_compra.tipo_compra === "PT";

  const { hasPriceErrors } = lines;
  const selectedCount = lines.count;
  const { mutateAsync: createOrder, isPending } = usePostPurchaseOrder({
    onHeaderFieldErrors,
    onLineErrors,
  });
  // Candado síncrono: `isPending` (el `disabled` del botón) llega un render
  // tarde y un doble clic creaba dos OC (EC-1087). El reenvío de "Reintentar
  // envío" comparte la llave, así que el candado también lo cubre.
  const submitLock = useMutationLock(POST_PURCHASE_ORDER_MUTATION_KEY);
  const isBlocked = pendingCreate.isBlocked;
  const isBusy = isPending || pendingCreate.isRetrying;
  // Solo los errores de renglones que siguen marcados.
  const visibleLineErrors = lineErrors.filter((entry) => lines.isSelected(entry.key));

  // ── Submit ───────────────────────────────────────────────────────────────
  const handleSubmit = () => {
    if (selectedCount === 0 || hasPriceErrors || isBlocked) return;
    if (!submitLock.isIdle()) return;

    // Encabezado y renglones en UN solo POST (nucleo-erp#1879). La clave y el
    // cuerpo se fijan AQUÍ, una sola vez: un reintento manda exactamente los
    // mismos bytes. Con un envío pendiente no hay otro.
    const sent = sentPurchaseOrderLines(lines);
    const submission = pendingCreate.begin(buildPurchaseOrderCreatePayload(step1Data, lines), {
      formId,
      lines: sent,
    });
    if (!submission) return;
    onLineErrors([]);

    createOrder({ submission, lines: sent })
      .then(() => {
        pendingCreate.clear();
        onSuccess?.();
      })
      .catch((error: unknown) => {
        // El toast y el reparto los hace la mutación. Sin respuesta, la OC pudo
        // registrarse: el envío queda pendiente. Cualquier otro error no
        // consumió la clave y el siguiente envío lleva una nueva.
        if (isCreateOutcomeUnknown(error)) pendingCreate.markLost();
        else pendingCreate.clear();
      });
  };

  return (
    <div className="space-y-4">
      {/* Con un envío sin respuesta, solo lectura: «Reintentar envío» manda los
          renglones ENVIADOS, así que un cambio aquí no viajaría (EC-1098). */}
      <fieldset disabled={isBlocked} className="min-w-0 disabled:opacity-60">
        {isProductoTerminado ? (
          <PurchaseOrderVariantLinesPicker lines={lines} monedaCodigo={monedaCodigo} />
        ) : (
          <PurchaseOrderProductLinesList
            catalog={onboardingData?.busqueda.productos ?? []}
            catalogTruncated={onboardingData?.busqueda.productos_truncado === true}
            lines={lines}
            monedaCodigo={monedaCodigo}
          />
        )}
      </fieldset>

      {/* ── Renglones rechazados por el backend ──────────────────────── */}
      {visibleLineErrors.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        >
          <p className="font-medium">Revisa estos productos:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {visibleLineErrors.map((entry) => (
              <li key={entry.key}>
                <span className="font-semibold">{entry.label}:</span> {entry.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* ── Acciones ───────────────────────────────────────────────────── */}
      <div className="flex justify-between pt-2">
        {/*
          Con un alta sin respuesta no se regresa: "Reintentar envío" manda el
          encabezado TAL COMO SE ENVIÓ, así que editarlo no viajaría a ningún
          lado. Mejor impedirlo que perderlo en silencio.
        */}
        <FormSecondaryButton
          label="Volver"
          onClick={onBack}
          disabled={isBusy || isBlocked}
          title={isBlocked ? "La orden pudo haberse registrado: reintenta el envío antes de cambiarla." : undefined}
        />
        <FormSubmitButton
          isPending={isPending}
          loadingLabel="Creando..."
          disabled={selectedCount === 0 || isBusy || hasPriceErrors || isBlocked}
          aria-describedby={isBlocked ? PURCHASE_ORDER_PENDING_NOTE_ID : undefined}
          onClick={(e) => {
            e.preventDefault();
            handleSubmit();
          }}
        >
          Crear Orden
        </FormSubmitButton>
      </div>
    </div>
  );
}
