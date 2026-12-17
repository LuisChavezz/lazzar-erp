"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { buildReceiptFormSchema, type ReceiptFormValues } from "../schemas/receipt.schema";
import { receiptOnboardingQueryKey, useReceiptOnboardingData } from "./useReceiptOnboardingData";
import {
  CREATE_RECEIPT_MUTATION_KEY,
  useCreateReceipt,
  type ReceiptPendingCreate,
  type ReceiptRetryTarget,
} from "./useCreateReceipt";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import type { ReceiptCreatePayload } from "../interfaces/receipt-onboarding.interface";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import type {
  ReceiptOnboardingData,
  ReceiptOrderCandidate,
  ReceiptOnboardingParams,
} from "../interfaces/receipt-onboarding.interface";
import { almacenesDeSucursal } from "@/src/features/purchase-orders/utils/purchaseOrderDelivery";
import {
  productionOrderWarehouseRule,
  purchaseOrderWarehouseRule,
  ruleInitialWarehouseId,
  type ReceiptWarehouseRule,
} from "../utils/receiptWarehouse";
import { recortarCantidades, tieneCantidadRecibida } from "../utils/receiptQuantities";
import {
  candidateHasLines,
  candidateKey,
  candidateLineTopes,
  candidateSucursalId,
  refreshCandidate,
} from "../utils/receiptCandidates";
import { buildReceiptPayload } from "../utils/buildReceiptPayload";
import { receiptSeriesOfrecidas } from "../utils/receiptSeries";
import {
  isReceiptSourceRejection,
  receiptLineErrors,
  receiptPayloadLineIds,
} from "../utils/receiptErrors";
import {
  reconciliationLinkRejection,
  reconciliationOfferTarget,
  resolveLinkedReconciliation,
  type ReconciliationChoice,
} from "../utils/receiptReconciliationLink";
import { useReceiptReconciliationOffer } from "./useReceiptReconciliationOffer";
import {
  RFID_RECONCILIATIONS_KEY,
  rfidReconciliationLabel,
} from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import type { RfidReconciliationBase } from "@/src/features/rfid-reconciliations/interfaces/rfid-reconciliation.interface";

/** Lo que `onSubmit` necesita y solo se conoce después de `useForm` (ver CLAUDE.md, Forms). */
interface ReceiptSubmitMeta {
  /** Encuadre RFID ligado (EC-985), o `null` sin encuadre. */
  encuadreRfid: number | null;
}

/** Las cantidades del formulario, para el reparto de un rechazo (ver `applyServerError`). */
interface ReceiptFormCantidades {
  read: () => ReceiptFormValues["cantidades"];
  write: (key: string, valor: string) => void;
}

interface UseReceiptFormParams {
  onSuccess: () => void;
  /**
   * La recepción pendiente (`useReceiptPendingCreate`), de la vista: con una
   * respuesta perdida no se registra otra hasta "Reintentar envío".
   */
  pendingCreate: ReceiptPendingCreate;
  candidate: ReceiptOrderCandidate;
  /**
   * Filtros de la consulta de la que salió la orden (`?q=&tipo_compra=`). El
   * formulario lee esa MISMA consulta: no pide nada nuevo y, tras un 400,
   * rearma la orden con lo que esa consulta devuelve ahora (con otros filtros
   * la orden podría quedar fuera de las 50 que trae la lista).
   */
  onboardingParams: ReceiptOnboardingParams;
  /**
   * El backend rechazó la OC, OP o SM elegida (`isReceiptSourceRejection`: ya
   * recibida, cancelada, no disponible…). El paso 1 vuelve a mostrar la lista
   * ya refrescada (EC-912, EC-1032).
   */
  onSourceRejected?: () => void;
  /**
   * Tras un 400 por renglón se relee el onboarding y el candidato se rearma con
   * esos datos (EC-919): topes y resumen dejan de ser los de la foto vieja.
   * `null` = la orden o la SM ya no está para recibir: vuelve al paso 1.
   */
  onCandidateRefreshed?: (candidate: ReceiptOrderCandidate | null) => void;
  /**
   * Encuadre RFID con que se abrió Nueva Recepción desde su aviso de aceptado
   * (EC-985): llega ligado y con su almacén puesto. `null` = flujo normal.
   */
  entryReconciliation?: RfidReconciliationBase | null;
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
  pendingCreate,
  candidate,
  onboardingParams,
  onSourceRejected,
  onCandidateRefreshed,
  entryReconciliation = null,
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

  // Solo las RT y RZ de la sucursal de la orden (EC-922, EC-1124): la recepción
  // se folia con la serie de esa sucursal (la de la OC, la OP o la SM).
  const seriesDisponibles = receiptSeriesOfrecidas(
    onboardingData?.catalogos.series_recepcion ?? [],
    candidateSucursalId(candidate),
  );
  const formSchema = buildReceiptFormSchema({ conRenglones, seriesDisponibles });

  // Encuadre que llegó por la URL (EC-985): entra ligado con SU almacén, si es
  // uno de los ofrecidos. Si no lo es, se recibe sin él y se dice por qué. Se
  // decide una vez, al montar, como el almacén inicial.
  const [entry] = useState(() => {
    if (!entryReconciliation) return { id: null, almacen: null, label: null, notice: null };
    const almacenOk = warehouses.some((w) => w.id_almacen === entryReconciliation.almacen);
    return almacenOk
      ? {
          id: entryReconciliation.id,
          almacen: entryReconciliation.almacen,
          label: rfidReconciliationLabel(entryReconciliation),
          notice: null,
        }
      : {
          id: null,
          almacen: null,
          label: null,
          notice: `El almacén del encuadre #${entryReconciliation.id} (${
            entryReconciliation.almacen_nombre?.trim() || `#${entryReconciliation.almacen}`
          }) no es de la sucursal de la orden: la recepción no lo puede llevar.`,
        };
  });

  // Regla del almacén destino (`receiptWarehouse`, EC-1123/EC-1124): una OC de
  // producto terminado y lo recibido de una OP (directa o de maquila) entran al
  // PRODUCTO TERMINADO (ALM-00) de la sucursal, sin elegir; una OC PT sin ALM-00
  // no se puede recibir. Una OC de materia prima propone su almacén. Con un
  // encuadre RFID de entrada arranca en el almacén del encuadre (se bloquea
  // aparte); el de una OC PT ya es el ALM-00 (el backend lo exige al crearlo),
  // así que la regla de la OC sigue valiendo aunque se quite el encuadre. El de
  // una OP puede ser otro: ahí manda el encuadre y el almacén queda libre.
  const warehouseRule: ReceiptWarehouseRule =
    candidate.type === "compra"
      ? purchaseOrderWarehouseRule(candidate.order, warehouses)
      : candidate.type === "produccion" && entry.almacen === null
        ? productionOrderWarehouseRule(warehouses)
        : { kind: "choose", initialId: 0 };
  const almacenFijo = warehouseRule.kind === "fixed";
  // Se calcula UNA vez al montar (el formulario se monta de nuevo con cada
  // orden elegida): un refetch del catálogo nunca pisa lo que el usuario haya
  // elegido después.
  const [almacenInicial] = useState(() => entry.almacen ?? ruleInitialWarehouseId(warehouseRule));

  // ── Encuadre RFID ligado (EC-985) ─────────────────────────────────────
  // `undefined`: se liga solo si hay exactamente uno; un id: ese; `null`: sin
  // encuadre (lo quitó el usuario o lo rechazó el backend).
  const initialChoice: ReconciliationChoice = entry.id ?? undefined;
  const [reconciliationChoice, setReconciliationChoice] = useState<ReconciliationChoice>(initialChoice);
  /** Rechazo del backend al ligarlo (`400 {"encuadre_rfid"}`), en el bloque del encuadre. */
  const [reconciliationError, setReconciliationError] = useState<string | null>(null);

  // ── Mutación ──────────────────────────────────────────────────────────
  const createReceiptMutation = useCreateReceipt();
  // Candado síncrono: `isPending` llega un render tarde y el `isSubmitting`
  // del form se suelta en cuanto se llama a `mutate` (EC-1087).
  const submitLock = useMutationLock(CREATE_RECEIPT_MUTATION_KEY);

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
      // Sin serie propuesta (EC-1124): RT o RZ la elige el usuario.
      serie_codigo: "",
      remision: "",
      facturas_referencia: [""],
      observaciones: "",
      cantidades: {},
    }),
    [almacenInicial],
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

  /**
   * Reparte el rechazo (con respuesta) de un alta de recepción: del primer envío
   * o de "Reintentar envío" (EC-1098), que no consumió la clave. Va ANTES de
   * `useForm` (la usa su `onSubmit`), así que las cantidades del formulario le
   * llegan por `cantidades` en lugar de leer `form`.
   */
  const applyServerError = (
    error: unknown,
    payload: ReceiptCreatePayload,
    cantidades: ReceiptFormCantidades,
  ) => {
    if (isReceiptSourceRejection(error)) {
      onSourceRejected?.();
      return;
    }
    // El encuadre ya no se puede ligar (EC-985): el formulario queda
    // igual, sin el encuadre, y la oferta se relee (uno ya ligado o
    // cancelado desaparece). El usuario vuelve a registrar; nunca se
    // reintenta solo sin el encuadre.
    const rejection = reconciliationLinkRejection(error);
    if (rejection) {
      setReconciliationError(rejection);
      setReconciliationChoice(null);
      void queryClient.invalidateQueries({ queryKey: [...RFID_RECONCILIATIONS_KEY, "receipt-offer"] });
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
      const recortadas = recortarCantidades(cantidades.read(), candidateLineTopes(fresh));
      for (const [key, valor] of Object.entries(recortadas)) {
        cantidades.write(key, valor);
      }
      onCandidateRefreshed?.(fresh);
      verError();
    })();
  };

  // ── Formulario TanStack ───────────────────────────────────────────────
  const form = useForm({
    defaultValues,
    onSubmitMeta: { encuadreRfid: null } as ReceiptSubmitMeta,
    onSubmit: async ({ value, meta }) => {
      if (!submitLock.isIdle()) return;
      if (pendingCreate.isBlocked) return;
      if (!validateForm(value)) return;

      const payload = buildReceiptPayload(candidate, value, undefined, meta.encuadreRfid);
      // La clave y el cuerpo se fijan AQUÍ, una sola vez: un reintento manda
      // exactamente los mismos bytes. Con un envío pendiente no hay otro.
      // `source`: la orden de este formulario, para que el rechazo de un
      // reenvío solo se reparta aquí si es la misma (EC-1098).
      const submission = pendingCreate.begin(payload, { payload, source: candidateKey(candidate) });
      if (!submission) return;
      setLineErrors({});
      setReconciliationError(null);

      createReceiptMutation.mutate({ submission, payload }, {
        onSuccess: () => {
          pendingCreate.clear();
          form.reset(defaultValues);
          onSuccess();
        },
        onError: (error) => {
          // Sin respuesta, la recepción pudo registrarse: el envío queda
          // pendiente. Otro error no consumió la clave y el siguiente envío
          // lleva una nueva.
          if (isCreateOutcomeUnknown(error)) {
            pendingCreate.markLost();
            return;
          }
          pendingCreate.clear();
          applyServerError(error, payload, {
            read: () => form.state.values.cantidades,
            write: (key, valor) => form.setFieldValue(`cantidades.${key}`, valor),
          });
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

  // ── Oferta de encuadre RFID (EC-985) ──────────────────────────────────
  // Se busca con la orden y el almacén elegidos; solo en OC y OP directa.
  const almacen = useStore(form.store, (state) => state.values.almacen);
  const offer = useReceiptReconciliationOffer(reconciliationOfferTarget(candidate, almacen));
  const linkedReconciliation = offer.hasLoaded
    ? resolveLinkedReconciliation(reconciliationChoice, offer.offers)
    : null;
  /** El encuadre elegido (o el de entrada) ya no está entre los ofrecidos. */
  const chosenUnavailable =
    offer.hasLoaded && typeof reconciliationChoice === "number" && linkedReconciliation === null;
  /**
   * El encuadre de entrada (`?encuadre=`) llega ligado aunque la oferta no
   * cargue (decisión 5): su id y su almacén ya vienen del encuadre. Si la
   * oferta sí carga y no lo trae, deja de ligarse (`chosenUnavailable`). El
   * backend lo vuelve a validar al registrar.
   */
  const entryLinkedWithoutOffer =
    entry.id !== null && reconciliationChoice === entry.id && !offer.hasLoaded;
  const linkedId = linkedReconciliation?.id ?? (entryLinkedWithoutOffer ? entry.id : null);
  /**
   * Con un encuadre ligado, el almacén es el suyo (el backend no lo compara,
   * nucleo-erp#1598). Mientras llega la oferta con uno ya elegido, también.
   */
  const almacenLocked =
    linkedId !== null || (typeof reconciliationChoice === "number" && offer.isLoading);

  // La regla se recalcula con cada catálogo, el valor inicial no: tras un
  // refetch (p. ej. después de un 400) la regla puede pasar a `fixed` con el
  // campo en otro valor. Un select deshabilitado nunca debe quedarse con un
  // valor que el usuario no puede cambiar: se lleva al ALM-00 de la regla. Con
  // un encuadre ligado manda su almacén (se bloquea aparte).
  const fixedWarehouseId = warehouseRule.kind === "fixed" ? warehouseRule.warehouseId : null;
  useEffect(() => {
    if (fixedWarehouseId === null || almacenLocked || almacen === fixedWarehouseId) return;
    form.setFieldValue("almacen", fixedWarehouseId);
  }, [fixedWarehouseId, almacenLocked, almacen, form]);

  /** Elegir un encuadre (`id`) o recibir sin él (`null`). */
  const selectReconciliation = (id: number | null) => {
    setReconciliationChoice(id);
    setReconciliationError(null);
  };
  /** Otro almacén es otra búsqueda: vuelve a ligarse solo si hay exactamente uno. */
  const handleAlmacenChange = () => {
    setReconciliationChoice(undefined);
    // El rechazo era de la búsqueda anterior. Otra orden ya monta un formulario
    // nuevo (y con él, sin error).
    setReconciliationError(null);
  };

  // ── Reset manual ──────────────────────────────────────────────────────
  const handleReset = () => {
    form.reset(defaultValues);
    setClientErrors({});
    setLineErrors({});
    setReconciliationChoice(initialChoice);
    setReconciliationError(null);
  };

  // ── Submit del DOM ────────────────────────────────────────────────────
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit({ encuadreRfid: linkedId });
  };

  // ── ID único para key del formulario ──────────────────────────────────
  const formKey = `receipt-${candidateKey(candidate)}`;

  return {
    form,
    formRef,
    cantidadesRef,
    formKey,
    isPending: createReceiptMutation.isPending || pendingCreate.isRetrying,
    /**
     * Destino del rechazo de "Reintentar envío" (EC-1098): la orden de este
     * formulario y su reparto, como el del alta.
     */
    retryTarget: {
      source: candidateKey(candidate),
      apply: (error: unknown, payload: ReceiptCreatePayload) =>
        applyServerError(error, payload, {
          read: () => form.state.values.cantidades,
          write: (key, valor) => form.setFieldValue(`cantidades.${key}`, valor),
        }),
    } satisfies ReceiptRetryTarget,
    /** Respuesta perdida: no se registra otra recepción hasta reintentar el envío. */
    isBlocked: pendingCreate.isBlocked,
    warehouses,
    almacenFijo,
    warehouseRule,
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
    reconciliation: {
      /** Se busca (OC/OP directa, almacén elegido y permiso de leer encuadres). */
      enabled: offer.enabled,
      offers: offer.offers,
      isLoading: offer.isLoading,
      isError: offer.isInitialError,
      refetch: offer.refetch,
      linked: linkedReconciliation,
      choice: reconciliationChoice,
      chosenUnavailable,
      error: reconciliationError,
      entryNotice: entry.notice,
      /** Nombre del encuadre de entrada que va ligado sin la oferta (búsqueda fallida). */
      linkedWithoutOfferLabel: entryLinkedWithoutOffer ? entry.label : null,
      almacenLocked,
      select: selectReconciliation,
    },
    handleAlmacenChange,
  };
}
