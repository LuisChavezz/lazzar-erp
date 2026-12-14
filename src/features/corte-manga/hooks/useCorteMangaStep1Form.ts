"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useSession } from "next-auth/react";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { getWorkOrderSaldo } from "@/src/utils/formatWorkOrderProgramado";
import { resolveAssignedOperator } from "@/src/utils/resolveAssignedOperator";
import type { WorkOrderPedidoSelectorRow } from "@/src/interfaces/work-order-pedido-selector.interface";
import {
  onboardingPedidoSelectionError,
  resolveOnboardingPedidoSelection,
} from "@/src/features/orders/utils/onboardingPedidoSelection";
import {
  CreateCorteMangaOrderFormSchema,
  type CreateCorteMangaOrderFormValues,
} from "../schemas/corte-manga-order.schema";
import { corteMangaPedidoSelector, useCorteMangaOnboardingCatalog } from "./useCorteMangaOnboarding";
import { CORTE_MANGA_PEDIDO_INELEGIBLE } from "../constants/corteMangaPedidoPicker";

interface UseCorteMangaStep1FormParams {
  /**
   * Encabezado ya capturado, propiedad de `CorteMangaOrderStepManager`. Al
   * "Regresar" desde el Paso 2 llega de vuelta con lo que el usuario había
   * elegido, así que el paso se repuebla solo.
   */
  initialValues: CreateCorteMangaOrderFormValues;
  onNext: (values: CreateCorteMangaOrderFormValues) => void;
}

/**
 * Paso 1 del alta de orden de corte de manga: encabezado (pedido y observaciones).
 * NO envía nada al backend — solo valida y entrega el encabezado al
 * orquestador, igual que `useReflectiveStep1Form`.
 *
 * El pedido se elige en un diálogo que busca en el servidor
 * (`onboarding/pedidos/`, EC-1095): este paso ya no descarga la lista de
 * pedidos. El elegido se resuelve por `ids` (fresco, con `elegible` de hoy):
 * así sigue visible al "Regresar" del Paso 2 aunque la búsqueda no lo traiga,
 * y si dejó de poderse elegir se dice por qué y no se deja avanzar.
 *
 * Del onboarding solo se pide el folio sugerido (`?vista=catalogos`); el
 * operador asignado es siempre quien crea la orden y se nombra con la sesión.
 */
export function useCorteMangaStep1Form({
  initialValues,
  onNext,
}: UseCorteMangaStep1FormParams) {
  const { data: session } = useSession();
  const { folioPreview } = useCorteMangaOnboardingCatalog();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  /** La fila que el usuario confirmó en el diálogo, mientras `ids` responde. */
  const [confirmedRow, setConfirmedRow] = useState<WorkOrderPedidoSelectorRow | null>(null);

  /** ¿Hay algún pedido que elegir? Decide el aviso de "no hay pedidos". */
  const totalQuery = corteMangaPedidoSelector.useTotal();

  /** Operador que quedará asignado: siempre el usuario autenticado. */
  const operadorAsignado = resolveAssignedOperator(session?.user);

  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  const clearError = (path: string) => {
    setErrors((prev) => {
      if (!(path in prev)) return prev;
      const next = { ...prev };
      delete next[path];
      return next;
    });
  };

  const form = useForm({
    defaultValues: initialValues,
    onSubmitMeta: { selectionError: null as string | null, selectionReady: false },
    onSubmit: ({ value, meta }) => {
      const parsed = CreateCorteMangaOrderFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          if (!nextErrors[key]) nextErrors[key] = issue.message;
        });
        setErrors(nextErrors);
        return;
      }

      // El pedido tiene que seguir siendo elegible HOY (respuesta de `ids`):
      // uno que otra orden acabó de cubrir, retenido o cancelado dejaría el
      // Paso 2 sin líneas que mostrar.
      if (meta.selectionError) {
        setErrors((prev) => ({ ...prev, pedido: meta.selectionError ?? "" }));
        return;
      }
      if (!meta.selectionReady) return;

      setErrors({});
      onNext(parsed.data);
    },
  });

  const pedidoId = useStore(form.store, (state) => state.values.pedido);
  const byId = corteMangaPedidoSelector.useById(pedidoId);
  const selection = resolveOnboardingPedidoSelection({
    pedidoId,
    itemsById: byId.itemsById,
    isResolved: byId.isResolved,
    confirmed: confirmedRow,
  });
  const selectionError = onboardingPedidoSelectionError(selection.status, CORTE_MANGA_PEDIDO_INELEGIBLE);
  const selectedSaldo = selection.row ? getWorkOrderSaldo(selection.row) : null;

  const handlePedidoSelect = (row: WorkOrderPedidoSelectorRow) => {
    setConfirmedRow(row);
    form.setFieldValue("pedido", row.id);
    clearError("pedido");
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit({
      selectionError,
      selectionReady: selection.status === "ok",
    });
  };

  return {
    form,
    operadorAsignado,
    folioPreview,
    totalPedidos: totalQuery.total,
    isLoadingPedidos: totalQuery.isLoading,
    isErrorPedidos: totalQuery.isInitialError,
    pedidosError: totalQuery.error,
    refetchPedidos: totalQuery.refetch,
    selectedPedido: selection.row,
    selectionStatus: selection.status,
    selectionError,
    selectedSaldo,
    /** La confirmación por `ids` falló sin datos: se ofrece reintentarla. */
    isSelectionRetryable: selection.status === "loading" && byId.isInitialError,
    retrySelection: byId.refetch,
    isPickerOpen,
    setIsPickerOpen,
    handlePedidoSelect,
    getError,
    clearError,
    handleFormSubmit,
  };
}
