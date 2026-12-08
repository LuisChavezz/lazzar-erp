"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { useBanks } from "@/src/features/banks/hooks/useBanks";
import { useCurrencies } from "@/src/features/currency/hooks/useCurrencies";
import { findLocalCurrencyId } from "@/src/features/currency/utils/currencyLookup";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";
import {
  BankAccountFormSchema,
  type BankAccountFormField,
  type BankAccountFormValues,
} from "../schemas/bank-account.schema";
import { useCreateBankAccount } from "./useCreateBankAccount";
import { useUpdateBankAccount } from "./useUpdateBankAccount";
import { CuentaBancaria } from "../interfaces/bank-account.interface";
import { bankSelectorOptions } from "../utils/bankSelectorOptions";

interface UseBankAccountFormParams {
  onSuccess: () => void;
  accountToEdit?: CuentaBancaria | null;
  /**
   * Candado del envío, del diálogo: se toma de forma síncrona al enviar (antes
   * de la validación) y se suelta al terminar. El diálogo lo lee para no
   * cerrarse a media petición (`runWithSubmitLock`).
   */
  submitLockRef: RefObject<boolean>;
}

/** `banco: 0` / `moneda: 0` son los centinelas de "Seleccionar...", que el schema rechaza. */
const createEmptyBankAccountForm = (): BankAccountFormValues => ({
  banco: 0,
  moneda: 0,
  alias: "",
  titular: "",
  sucursal_bancaria: "",
  numero_cuenta: "",
  clabe: "",
  numero_cliente: "",
  convenio: "",
  fecha_apertura: "",
  observaciones: "",
});

/** Los campos nullable del backend se muestran como `""` y vuelven a `null` en el payload. */
const valuesFromAccount = (cuenta: CuentaBancaria): BankAccountFormValues => ({
  banco: cuenta.banco,
  moneda: cuenta.moneda,
  alias: cuenta.alias ?? "",
  titular: cuenta.titular ?? "",
  sucursal_bancaria: cuenta.sucursal_bancaria ?? "",
  numero_cuenta: cuenta.numero_cuenta ?? "",
  clabe: cuenta.clabe ?? "",
  numero_cliente: cuenta.numero_cliente ?? "",
  convenio: cuenta.convenio ?? "",
  fecha_apertura: cuenta.fecha_apertura ?? "",
  observaciones: cuenta.observaciones ?? "",
});

/**
 * Alta y edición de una cuenta bancaria (mismo formulario). No sincroniza
 * valores con un efecto: la lista monta el formulario con un `key` por apertura
 * (`useDialogSession`), así que cada registro arranca de cero.
 */
export function useBankAccountForm({
  onSuccess,
  accountToEdit,
  submitLockRef,
}: UseBankAccountFormParams) {
  const isEditing = Boolean(accountToEdit?.id);

  // Catálogos que alimentan los selects de los dos FK. Se REUSAN los hooks ya
  // existentes (el selector de `banks` y el de monedas de `nucleo/monedas/`).
  const { banks, hasLoaded: hasLoadedBanks, isLoading: isLoadingBanks } = useBanks();
  const { data: currencies = [], isLoading: isLoadingCurrencies } = useCurrencies();

  // Conserva referencia al form para scroll superior suave al limpiar.
  const formRef = useRef<HTMLFormElement | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Errores por campo (de cliente y de servidor): ver `useFormFieldErrors`.
  const {
    getError,
    setServerFieldError,
    setClientFieldError,
    clearClientFieldError,
    clearFieldErrors,
    replaceClientErrors,
    clearServerErrors,
    clearAllErrors,
  } = useFormFieldErrors<BankAccountFormField>();

  const [defaultValues] = useState<BankAccountFormValues>(() =>
    accountToEdit ? valuesFromAccount(accountToEdit) : createEmptyBankAccountForm(),
  );

  const { mutateAsync: createBankAccount, isPending: isCreating } =
    useCreateBankAccount(setServerFieldError);
  const { mutateAsync: updateBankAccount, isPending: isUpdating } =
    useUpdateBankAccount(setServerFieldError);

  const validateField = (
    field: BankAccountFormField,
    value: BankAccountFormValues[BankAccountFormField],
  ) => {
    const parsed = BankAccountFormSchema.shape[field].safeParse(value);
    if (parsed.success) {
      clearClientFieldError(field);
      return true;
    }
    setClientFieldError(field, parsed.error.issues[0]?.message ?? "Valor inválido");
    return false;
  };

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      clearServerErrors();

      const parsed = BankAccountFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Partial<Record<BankAccountFormField, string>> = {};
        parsed.error.issues.forEach((issue) => {
          const field = issue.path[0] as BankAccountFormField;
          if (field && !nextErrors[field]) nextErrors[field] = issue.message;
        });
        replaceClientErrors(nextErrors);
        return;
      }
      replaceClientErrors({});

      setIsSubmitting(true);
      try {
        // Los campos opcionales viajan como null cuando quedan vacíos: el
        // backend los declara nullable y "" guardaría una cadena basura que
        // luego se lee como un dato existente pero en blanco.
        const optional = (raw: string, uppercase = false) => {
          const trimmed = uppercase ? raw.trim().toUpperCase() : raw.trim();
          return trimmed ? trimmed : null;
        };

        // NO se envían `empresa` (la resuelve el backend), `saldo_actual` (lo
        // mantienen `PagoService`/`CobroService`) ni `activo` (acción de fila).
        const payload = {
          banco: value.banco,
          moneda: value.moneda,
          alias: value.alias.trim().toUpperCase(),
          titular: optional(value.titular, true),
          sucursal_bancaria: optional(value.sucursal_bancaria, true),
          // Identificadores numéricos: se recortan pero NO se pasan a mayúsculas
          // (ver `BankAccountForm`, misma razón por la que no llevan
          // `forceUppercase`).
          numero_cuenta: optional(value.numero_cuenta),
          clabe: optional(value.clabe),
          numero_cliente: optional(value.numero_cliente, true),
          convenio: optional(value.convenio, true),
          // `fecha_apertura` viaja explícita: vacía significa `null`. Omitirla en
          // el PATCH significaría "conservar", no "limpiar"; enviarla siempre
          // hace que el formulario signifique lo mismo al crear y al editar.
          fecha_apertura: optional(value.fecha_apertura),
          observaciones: optional(value.observaciones),
        };

        if (isEditing && accountToEdit) {
          await updateBankAccount({ id: accountToEdit.id, ...payload });
        } else {
          await createBankAccount(payload);
        }

        onSuccess();
      } catch {
        // El `onError` de la mutación ya avisó con el toast y pintó los errores
        // por campo (p. ej. la moneda fija de una cuenta con operaciones); el
        // diálogo sigue abierto con lo capturado.
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  // Selector de banco: solo los ACTIVOS, más el banco ya elegido aunque esté
  // inactivo (el de la cuenta en edición y el valor actual), para que la
  // selección vigente siempre se vea (EC-1011).
  const selectedBanco = useStore(form.store, (state) => state.values.banco);
  const bankOptions = bankSelectorOptions(
    banks,
    [selectedBanco, accountToEdit?.banco ?? 0],
    // Solo con el catálogo cargado: antes, toda selección "faltaría".
    hasLoadedBanks && accountToEdit
      ? (id) => (id === accountToEdit.banco ? accountToEdit.banco_nombre ?? `Banco #${id}` : `Banco #${id}`)
      : undefined,
  );

  // Moneda preseleccionada en el alta (EC-1069): MXN si el catálogo trae una
  // sola activa. Llega con el catálogo, así que se coloca con el campo vacío,
  // una vez, sin pisar una elección. Al editar manda la de la cuenta (el
  // backend rechaza cambiarla si ya tiene operaciones).
  const localCurrencyId = isEditing ? null : findLocalCurrencyId(currencies);
  useLateFieldDefault({
    defaultValue: localCurrencyId,
    empty: 0,
    read: () => form.getFieldValue("moneda"),
    write: (id) => form.setFieldValue("moneda", id, { dontUpdateMeta: true }),
  });

  const isPending = isCreating || isUpdating || isSubmitting;

  const handleReset = () => {
    if (submitLockRef.current) return;
    // En el alta, "Limpiar" vuelve a la moneda preseleccionada.
    form.reset(
      localCurrencyId !== null ? { ...defaultValues, moneda: localCurrencyId } : defaultValues,
    );
    clearAllErrors();
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit());
  };

  return {
    form,
    formRef,
    isPending,
    isEditing,
    bankOptions,
    isLoadingBanks,
    currencies,
    isLoadingCurrencies,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  };
}
