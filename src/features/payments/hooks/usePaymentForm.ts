"use client";

import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import { useLineItemsFormErrors } from "@/src/hooks/useLineItemsFormErrors";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { useBankAccounts } from "@/src/features/bank-accounts/hooks/useBankAccounts";
import {
  PagoFormSchema,
  createPagoForm,
  monedaIdDelPago,
  type PagoLineFormValues,
} from "../schemas/payment.schema";
import { buildPagoPayload } from "../utils/buildPagoPayload";
import {
  parsePagoError,
  useCreatePago,
  type PagoPendingCreate,
  type ParsedPagoError,
} from "./useCreatePago";
import type { CuentaPorPagar } from "@/src/features/accounts-payable/interfaces/accounts-payable.interface";
import { pickSingleBankAccountId } from "@/src/features/bank-accounts/utils/singleBankAccount";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";

/** Siembra una línea a partir de una CxP elegida en el Paso 1. */
export const lineFromCuentaPorPagar = (cuenta: CuentaPorPagar): PagoLineFormValues => ({
  cxp: cuenta.id,
  saldo: cuenta.saldo,
  moneda_id: cuenta.moneda_id,
  moneda_codigo: cuenta.moneda_codigo,
  factura_folio: cuenta.factura_proveedor_folio ?? `CxP #${cuenta.id}`,
  // El importe arranca en el SALDO COMPLETO: aplicar la factura entera es el
  // caso normal, y dejarlo vacío obligaría a teclear el mismo número que ya se
  // muestra al lado. Es editable para permitir el abono parcial.
  importe_aplicado: cuenta.saldo,
  observaciones: "",
});

/** Lo que el Paso 1 decidió: el proveedor y las CxP vigentes elegidas. */
export interface PagoSeed {
  proveedor: { id: number; nombre: string };
  cuentas: CuentaPorPagar[];
}

/** Las líneas con que arranca el Paso 2 (y a las que regresa "Limpiar"). */
const formFromSeed = (seed: PagoSeed) =>
  createPagoForm(seed.proveedor.id, seed.cuentas.map(lineFromCuentaPorPagar));

/**
 * Paso 2 ("Pago") del alta de un pago: cuenta bancaria, datos del pago e
 * importe por línea. El proveedor y las CxP llegan del Paso 1 (`seed`); para
 * cambiarlos se regresa, y lo capturado aquí se descarta.
 *
 * La cuenta bancaria solo se elige entre las ACTIVAS cuya moneda (id) es la de
 * las facturas: el backend lo exige al aplicar (nucleo-erp#1549). Como todas las
 * ofrecidas comparten moneda, cambiar de cuenta nunca toca las líneas.
 *
 * `submitLockRef` es el ÚNICO candado del envío y es del asistente: se toma de
 * forma síncrona al enviar, ANTES de la validación, y se suelta al terminar. El
 * diálogo lo lee para no cerrarse a media petición.
 */
export function usePaymentForm({
  seed,
  onSuccess,
  submitLockRef,
  pendingCreate,
}: {
  seed: PagoSeed;
  onSuccess?: () => void;
  submitLockRef: RefObject<boolean>;
  /**
   * El alta pendiente de la LISTA (`usePagoPendingCreate`, EC-1030): vive fuera
   * del diálogo, así que ni regresar al Paso 1 ni cerrar y volver a abrir la
   * borran. Obligatoria: una propia del paso se borraría al cerrar.
   */
  pendingCreate: PagoPendingCreate;
}) {
  // ── Catálogo de cuentas bancarias ────────────────────────────────────────
  const {
    bankAccounts,
    hasLoaded: hasLoadedBankAccounts,
    isLoading: isLoadingFormData,
    isError: isErrorBankAccounts,
  } = useBankAccounts();
  // Solo cuenta "falló la PRIMERA carga": un refetch fallido con datos en caché
  // no debe tirar el formulario y las líneas ya capturadas.
  const isErrorFormData = isErrorBankAccounts && !hasLoadedBankAccounts;

  // Moneda (id y código) de las facturas elegidas en el Paso 1.
  const seedLines = seed.cuentas.map(lineFromCuentaPorPagar);
  const monedaId = monedaIdDelPago(seedLines) ?? null;
  const monedaCodigo = seedLines[0]?.moneda_codigo ?? null;

  // Solo cuentas ACTIVAS y en la moneda de las facturas.
  const bankAccountOptions = bankAccounts
    .filter((c) => c.activo && monedaId !== null && c.moneda === monedaId)
    .map((c) => ({
      value: c.id,
      moneda: c.moneda,
      label: [c.alias, c.banco_nombre, c.moneda_codigo].filter(Boolean).join(" · "),
    }));
  const hasActiveBankAccounts = bankAccounts.some((c) => c.activo);
  // La única cuenta activa en la moneda de las facturas, si la hay (EC-1069).
  const singleBankAccountId = pickSingleBankAccountId(bankAccounts, monedaId);

  // ── Estado de UI ─────────────────────────────────────────────────────────
  // Errores de cabecera y de línea, y el banner de "todo o nada" (helper
  // compartido con el alta de cobros).
  const {
    getError,
    clearError,
    resetLineErrors,
    applyValidationIssues,
    applyServerError,
    clearErrors,
    serverBanner,
    setServerBanner,
  } = useLineItemsFormErrors({
    linesKey: "pago_detalles",
    totalField: "total_pagado",
    bannerPrefix: "No se registró ningún pago.",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sin confirmar el resultado, el banner no puede decir que no se registró
  // nada: lo explica el aviso del envío pendiente (`PendingCreateNotice`).
  const handleServerError = (parsed: ParsedPagoError) => {
    if (parsed.unconfirmed) setServerBanner(null);
    else applyServerError(parsed);
  };
  const { mutateAsync: createPagoMutation, isPending: isCreating } =
    useCreatePago(handleServerError);

  // ── Formulario ───────────────────────────────────────────────────────────
  // Solo al montar: proveedor y líneas no cambian dentro del Paso 2.
  const [defaultValues] = useState(() => formFromSeed(seed));
  // Claves de las líneas sembradas.
  const lineKeyCounter = useRef(defaultValues.pago_detalles.length);
  const [lineKeys, setLineKeys] = useState<number[]>(() =>
    defaultValues.pago_detalles.map((_, index) => index),
  );

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setServerBanner(null);

      const parsed = PagoFormSchema.safeParse(value);
      if (!parsed.success) {
        applyValidationIssues(parsed.error.issues);
        return;
      }
      clearErrors();

      // El reenvío concurrente lo impide el candado del envío (`submitLockRef`).
      // La clave y el cuerpo se fijan AQUÍ, una sola vez: un reintento manda
      // exactamente los mismos bytes. Con un envío pendiente no hay otro.
      const lines = parsed.data.pago_detalles;
      const submission = pendingCreate.begin(buildPagoPayload(parsed.data), lines);
      if (!submission) return;
      setIsSubmitting(true);

      try {
        await createPagoMutation({ submission, lines });
        pendingCreate.clear();
        clearErrors();
        setServerBanner(null);
        onSuccess?.();
      } catch (error) {
        // El error ya se repartió en `handleServerError` (banner + errores por
        // campo/línea) y el toast salió desde la mutación. Se captura aquí a
        // propósito: sin este `catch`, el rechazo de `mutateAsync` escaparía por
        // el `void form.handleSubmit()` como unhandled rejection. Sin respuesta,
        // el envío queda pendiente; cualquier otro error no consumió la clave y
        // el siguiente envío lleva una nueva.
        if (isCreateOutcomeUnknown(error)) pendingCreate.markLost();
        else pendingCreate.clear();
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  const isPending = isSubmitting || isCreating;

  // ── Líneas ───────────────────────────────────────────────────────────────
  const removeLine = (index: number) => {
    form.removeFieldValue("pago_detalles", index);
    setLineKeys((prev) => prev.filter((_, i) => i !== index));
    resetLineErrors();
  };

  /**
   * Elegir la cuenta guarda también su moneda (id), para validar que sea la de
   * las facturas. Las ofrecidas ya comparten esa moneda: las líneas se quedan.
   */
  const handleCuentaChange = (cuentaId: number) => {
    const account = bankAccountOptions.find((option) => option.value === cuentaId);
    form.setFieldValue("cuenta_bancaria", cuentaId);
    form.setFieldValue("cuenta_moneda", account?.moneda ?? null);
    clearError("cuenta_bancaria");
  };

  // ── Cuenta preseleccionada (EC-1069) ─────────────────────────────────────
  // Con UNA sola cuenta activa en la moneda de las facturas, se elige sola;
  // con varias o ninguna, el usuario elige. Editable: solo con el campo vacío
  // y una vez, así que nunca pisa una elección. La moneda es la de las CxP del
  // Paso 1: cambiarla es regresar a ese paso, y al volver se decide de nuevo.
  useLateFieldDefault({
    defaultValue: singleBankAccountId,
    empty: 0,
    read: () => form.getFieldValue("cuenta_bancaria"),
    write: handleCuentaChange,
  });

  // ── Submit / reset ───────────────────────────────────────────────────────
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    // El botón ya está deshabilitado; cubre un envío por otra vía.
    if (pendingCreate.isBlocked) return;
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit());
  };

  const handleReset = () => {
    if (submitLockRef.current) return;
    // Valores frescos: las líneas del Paso 1 con su importe original y la
    // cabecera en blanco.
    form.reset(formFromSeed(seed));
    // "Limpiar" vuelve a la cuenta preseleccionada, si la hay.
    if (singleBankAccountId !== null) handleCuentaChange(singleBankAccountId);
    setLineKeys(seed.cuentas.map(() => lineKeyCounter.current++));
    clearErrors();
    setServerBanner(null);
  };

  return {
    form,
    isPending,
    isLoadingFormData,
    isErrorFormData,
    hasActiveBankAccounts,
    bankAccountOptions,
    monedaCodigo,
    lineKeys,
    serverBanner,
    dismissBanner: () => setServerBanner(null),
    pendingCreate,
    /**
     * "Reintentar envío" desde este paso: un error definitivo del reenvío (un
     * `400` de saldo) se reparte en los campos y las líneas, como en el alta.
     */
    retryPendingCreate: () =>
      void pendingCreate.retry({
        onFailed: (error, lines) => applyServerError(parsePagoError(error, lines)),
      }),
    getError,
    clearError,
    removeLine,
    handleCuentaChange,
    handleFormSubmit,
    handleReset,
  };
}
