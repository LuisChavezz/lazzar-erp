"use client";

import { useForm } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { buildReceiptFormSchema, type ReceiptFormValues } from "../schemas/receipt.schema";
import { receiptOnboardingQueryKey, useReceiptOnboardingData } from "./useReceiptOnboardingData";
import { useCreateReceipt } from "./useCreateReceipt";
import type {
  ReceiptOnboardingData,
  ReceiptOrderCandidate,
  ReceiptOnboardingParams,
} from "../interfaces/receipt-onboarding.interface";
import {
  almacenesDeSucursal,
  almacenPreseleccionado,
} from "@/src/features/purchase-orders/utils/purchaseOrderDelivery";
import { recortarCantidades, tieneCantidadRecibida } from "../utils/receiptQuantities";
import {
  candidateHasLines,
  candidateKey,
  candidateLineTopes,
  candidateSucursalId,
  refreshCandidate,
} from "../utils/receiptCandidates";
import { buildReceiptPayload } from "../utils/buildReceiptPayload";
import {
  receiptSeriePreseleccionada,
  receiptSeriesOfrecidas,
} from "../utils/receiptSeries";
import {
  isSalidaMaquilaRejection,
  receiptLineErrors,
  receiptPayloadLineIds,
} from "../utils/receiptErrors";

interface UseReceiptFormParams {
  onSuccess: () => void;
  candidate: ReceiptOrderCandidate;
  /**
   * Filtros de la consulta de la que salió la orden (`?q=&tipo_compra=`). El
   * formulario lee esa MISMA consulta: no pide nada nuevo y, tras un 400,
   * rearma la orden con lo que esa consulta devuelve ahora (con otros filtros
   * la orden podría quedar fuera de las 50 que trae la lista).
   */
  onboardingParams: ReceiptOnboardingParams;
  /**
   * El backend rechazó la SM (400 en `salida_maquila`: ya recibida, cancelada…).
   * El paso 1 vuelve a mostrar la lista ya refrescada (EC-912).
   */
  onSalidaMaquilaRejected?: () => void;
  /**
   * Tras un 400 por renglón se relee el onboarding y el candidato se rearma con
   * esos datos (EC-919): topes y resumen dejan de ser los de la foto vieja.
   * `null` = la orden o la SM ya no está para recibir: vuelve al paso 1.
   */
  onCandidateRefreshed?: (candidate: ReceiptOrderCandidate | null) => void;
}

type ReceiptFormField = keyof ReceiptFormValues;

// Busca el primer campo inválido y mueve el viewport hasta él. Los inputs de
// cantidad no llevan `name` (`QuantitySelector`), así que un error en
// `cantidades` sin ningún campo de cabecera inválido ancla a su sección
// (`cantidadesSection`), que va después de la cabecera en el DOM (EC-893).
const scrollToFirstValidationError = (
  formElement: HTMLFormElement,
  issuePaths: string[],
  cantidadesSection: HTMLElement | null,
) => {
  if (issuePaths.length === 0) return;

  const controls = Array.from(
    formElement.querySelectorAll<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >("input, select, textarea"),
  ).filter(
    (el) =>
      Boolean(el.name) &&
      !el.disabled &&
      !(el instanceof HTMLInputElement && el.type === "hidden"),
  );

  const firstInvalid = controls.find((control) =>
    issuePaths.some(
      (path) =>
        control.name === path ||
        path.startsWith(`${control.name}.`) ||
        control.name.startsWith(`${path}.`),
    ),
  );

  if (firstInvalid) {
    firstInvalid.scrollIntoView({ behavior: "smooth", block: "center" });
    firstInvalid.focus({ preventScroll: true });
    return;
  }

  if (cantidadesSection && issuePaths.includes("cantidades")) {
    cantidadesSection.scrollIntoView({ behavior: "smooth", block: "center" });
    // Como los campos de cabecera: el foco va a la primera cantidad. Sin
    // inputs (orden sin renglones o sin piezas recibibles) se queda donde está.
    cantidadesSection
      .querySelector<HTMLInputElement>("input")
      ?.focus({ preventScroll: true });
  }
};

export function useReceiptForm({
  onSuccess,
  candidate,
  onboardingParams,
  onSalidaMaquilaRejected,
  onCandidateRefreshed,
}: UseReceiptFormParams) {
  const queryClient = useQueryClient();
  // ── Catálogos desde onboarding ────────────────────────────────────────
  const { onboardingData } = useReceiptOnboardingData(onboardingParams);
  const allWarehouses = onboardingData?.catalogos.almacenes ?? [];
  // Solo se ofrecen los almacenes de la sucursal de la orden (EC-796), que
  // son los únicos que el backend acepta al recibir, sea OC u OP (compara
  // contra `oc.sucursal` u `op.sucursal`, o la de la SM de OB/OR); los que no
  // tienen sucursal también los rechaza, así que quedan fuera.
  const warehouses = almacenesDeSucursal(allWarehouses, candidateSucursalId(candidate));

  // La SM de OB/OR se recibe sin renglones (`detalle: []`, EC-912): ahí no se
  // exige ninguna cantidad.
  const conRenglones = candidateHasLines(candidate);

  // Solo las series de la sucursal de la orden (EC-922): la recepción se folia
  // con la serie de esa sucursal (la de la OC, la OP o la SM). Si la lista del
  // onboarding pudo venir recortada, RC, RT y RZ (`receiptSeriesOfrecidas`).
  const seriesDisponibles = receiptSeriesOfrecidas(
    onboardingData?.catalogos.series_recepcion ?? [],
    candidateSucursalId(candidate),
  );
  const formSchema = buildReceiptFormSchema({ conRenglones, seriesDisponibles });

  // Almacén destino elegido en la OC, si está entre los ofrecidos. Se calcula
  // UNA vez al montar (el formulario se monta de nuevo con cada orden elegida):
  // un refetch del catálogo nunca pisa lo que el usuario haya elegido después.
  const [almacenInicial] = useState(() =>
    candidate.type === "compra"
      ? almacenPreseleccionado(candidate.order.almacen_id, warehouses)
      : 0,
  );
  // Igual con la serie: RC si la sucursal la tiene, o la única que haya.
  const [serieInicial] = useState(() => receiptSeriePreseleccionada(seriesDisponibles));

  // ── Mutación ──────────────────────────────────────────────────────────
  const createReceiptMutation = useCreateReceipt();

  // ── Referencia del formulario ─────────────────────────────────────────
  const formRef = useRef<HTMLFormElement | null>(null);
  // Sección de cantidades (o su aviso, si la orden no trae renglones): destino
  // del scroll cuando el error está en `cantidades`.
  const cantidadesRef = useRef<HTMLElement | null>(null);

  // ── Errores de validación ─────────────────────────────────────────────
  const [clientErrors, setClientErrors] = useState<
    Partial<Record<ReceiptFormField, string>>
  >({});
  /**
   * 400 del backend repartido por renglón (EC-919), por id de renglón. Se
   * borra el de un renglón al cambiar su cantidad, y todos al volver a enviar.
   */
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});

  // ── Valores por defecto ───────────────────────────────────────────────
  const defaultValues = useMemo<ReceiptFormValues>(
    () => ({
      almacen: almacenInicial,
      serie_codigo: serieInicial,
      remision: "",
      factura_referencia: "",
      observaciones: "",
      cantidades: {},
    }),
    [almacenInicial, serieInicial],
  );

  // ── Limpia error de un campo ──────────────────────────────────────────
  const clearFieldErrors = (field: ReceiptFormField) => {
    setClientErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // ── Valida campo en onBlur ────────────────────────────────────────────
  const validateField = (
    field: ReceiptFormField,
    value: ReceiptFormValues[ReceiptFormField],
  ) => {
    const fieldSchema = formSchema.shape[field];
    const parsed = fieldSchema.safeParse(value);
    if (parsed.success) {
      setClientErrors((prev) => {
        if (!(field in prev)) return prev;
        const next = { ...prev };
        delete next[field];
        return next;
      });
      return true;
    }

    const message = parsed.error.issues[0]?.message ?? "Valor inválido";
    setClientErrors((prev) => ({ ...prev, [field]: message }));
    return false;
  };

  // ── Valida formulario completo ────────────────────────────────────────
  const validateForm = (values: ReceiptFormValues) => {
    const parsed = formSchema.safeParse(values);
    if (parsed.success) {
      setClientErrors({});
      return true;
    }

    const nextErrors: Partial<Record<ReceiptFormField, string>> = {};
    const issuePaths: string[] = [];

    parsed.error.issues.forEach((issue) => {
      const field = issue.path[0] as ReceiptFormField;
      issuePaths.push(String(field));
      if (!field || nextErrors[field]) return;
      nextErrors[field] = issue.message;
    });

    setClientErrors(nextErrors);

    if (formRef.current) {
      setTimeout(() => {
        scrollToFirstValidationError(
          formRef.current!,
          issuePaths,
          cantidadesRef.current,
        );
      }, 0);
    }

    return false;
  };

  // ── Obtiene error de campo en formato FormFieldError ──────────────────
  const getError = (field: ReceiptFormField) => {
    const message = clientErrors[field];
    return message ? ({ message } as FormFieldError) : undefined;
  };

  // ── Formulario TanStack ───────────────────────────────────────────────
  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      if (!validateForm(value)) return;

      const payload = buildReceiptPayload(candidate, value);
      setLineErrors({});

      createReceiptMutation.mutate(payload, {
        onSuccess: () => {
          form.reset(defaultValues);
          onSuccess();
        },
        onError: (error) => {
          if (isSalidaMaquilaRejection(error)) {
            onSalidaMaquilaRejected?.();
            return;
          }
          const { porRenglon } = receiptLineErrors(error, receiptPayloadLineIds(payload));
          if (Object.keys(porRenglon).length === 0) return;
          setLineErrors(porRenglon);
          // El renglón con error queda abierto en el panel: se lleva la vista ahí.
          const verError = () =>
            setTimeout(() => {
              cantidadesRef.current
                ?.querySelector<HTMLElement>("[data-line-error]")
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }, 0);
          verError();
          // El 400 dice que la foto del candidato está vieja (otra recepción se
          // adelantó): se relee el onboarding y se rearma con lo que hay ahora.
          // Lo capturado se conserva, recortado al tope nuevo de cada renglón.
          void (async () => {
            await queryClient.invalidateQueries({ queryKey: ["receipt-onboarding-data"] });
            const data = queryClient.getQueryData<ReceiptOnboardingData>(
              receiptOnboardingQueryKey(onboardingParams),
            );
            if (!data) return;
            const fresh = refreshCandidate(candidate, data.busqueda);
            if (!fresh) {
              toast.error(
                "La orden ya no tiene piezas por recibir (se recibió o canceló en otra parte). Elige otra.",
                { duration: 8000 },
              );
              onCandidateRefreshed?.(null);
              return;
            }
            const recortadas = recortarCantidades(form.state.values.cantidades, candidateLineTopes(fresh));
            for (const [key, valor] of Object.entries(recortadas)) {
              form.setFieldValue(`cantidades.${key}`, valor);
            }
            onCandidateRefreshed?.(fresh);
            verError();
          })();
        },
      });
    },
  });

  // ── Cambio de una cantidad ────────────────────────────────────────────
  // Guarda el valor del renglón y quita el error de `cantidades` solo si, con
  // el cambio, ya hay al menos una cantidad recibida: un "−" en 0 o un "+"
  // topado no lo borran (el formulario seguiría siendo inválido).
  const handleCantidadChange = (lineId: number, valor: string) => {
    const key = String(lineId);
    form.setFieldValue(`cantidades.${key}`, valor);
    setLineErrors((prev) => {
      if (!(lineId in prev)) return prev;
      const next = { ...prev };
      delete next[lineId];
      return next;
    });
    const cantidades = { ...form.state.values.cantidades, [key]: valor };
    if (Object.values(cantidades).some(tieneCantidadRecibida)) {
      clearFieldErrors("cantidades");
    }
  };

  // ── Reset manual ──────────────────────────────────────────────────────
  const handleReset = () => {
    form.reset(defaultValues);
    setClientErrors({});
    setLineErrors({});
  };

  // ── Submit del DOM ────────────────────────────────────────────────────
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  // ── ID único para key del formulario ──────────────────────────────────
  const formKey = `receipt-${candidateKey(candidate)}`;

  return {
    form,
    formRef,
    cantidadesRef,
    formKey,
    isPending: createReceiptMutation.isPending,
    warehouses,
    seriesDisponibles,
    conRenglones,
    candidate,
    getError,
    lineErrors,
    clearFieldErrors,
    validateField,
    handleCantidadChange,
    handleReset,
    handleFormSubmit,
  };
}
