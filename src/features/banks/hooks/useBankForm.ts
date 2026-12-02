"use client";

import { useForm } from "@tanstack/react-form";
import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import { BankFormSchema, type BankFormField, type BankFormValues } from "../schemas/bank.schema";
import { useCreateBank } from "./useCreateBank";
import { useUpdateBank } from "./useUpdateBank";
import { Banco } from "../interfaces/bank.interface";

interface UseBankFormParams {
  onSuccess: () => void;
  bankToEdit?: Banco | null;
  /**
   * Candado del envío, del diálogo: se toma de forma síncrona al enviar (antes
   * de la validación) y se suelta al terminar. El diálogo lo lee para no
   * cerrarse a media petición (`runWithSubmitLock`).
   */
  submitLockRef: RefObject<boolean>;
}

const EMPTY_VALUES: BankFormValues = { nombre: "", codigo: "", swift: "", observaciones: "" };

/** Los campos nullable del backend se muestran como `""` y vuelven a `null` en el payload. */
const valuesFromBank = (banco: Banco): BankFormValues => ({
  nombre: banco.nombre ?? "",
  codigo: banco.codigo ?? "",
  swift: banco.swift ?? "",
  observaciones: banco.observaciones ?? "",
});

/**
 * Alta y edición de un banco (mismo formulario). No sincroniza valores con un
 * efecto: la lista monta el formulario con un `key` por apertura
 * (`useDialogSession`), así que cada registro arranca de cero.
 */
export function useBankForm({ onSuccess, bankToEdit, submitLockRef }: UseBankFormParams) {
  const isEditing = Boolean(bankToEdit?.id);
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
  } = useFormFieldErrors<BankFormField>();

  const [defaultValues] = useState<BankFormValues>(() =>
    bankToEdit ? valuesFromBank(bankToEdit) : EMPTY_VALUES,
  );

  const { mutateAsync: createBank, isPending: isCreating } = useCreateBank(setServerFieldError);
  const { mutateAsync: updateBank, isPending: isUpdating } = useUpdateBank(setServerFieldError);

  /** Valida un solo campo en blur. */
  const validateField = (field: BankFormField, value: BankFormValues[BankFormField]) => {
    const parsed = BankFormSchema.shape[field].safeParse(value);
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

      const parsed = BankFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Partial<Record<BankFormField, string>> = {};
        parsed.error.issues.forEach((issue) => {
          const field = issue.path[0] as BankFormField;
          if (field && !nextErrors[field]) nextErrors[field] = issue.message;
        });
        replaceClientErrors(nextErrors);
        scrollToFirstValidationError(formRef.current, Object.keys(nextErrors));
        return;
      }
      replaceClientErrors({});

      setIsSubmitting(true);
      try {
        // Los opcionales viajan como `null` si quedan vacíos: el backend los
        // declara nullable y "" guardaría un dato en blanco. `empresa` NO se
        // envía: la resuelve el backend a partir del usuario.
        const swift = value.swift.trim().toUpperCase();
        const observaciones = value.observaciones.trim();
        const payload = {
          nombre: value.nombre.trim().toUpperCase(),
          codigo: value.codigo.trim().toUpperCase(),
          swift: swift ? swift : null,
          observaciones: observaciones ? observaciones : null,
        };

        if (isEditing && bankToEdit) {
          await updateBank({ id: bankToEdit.id, ...payload });
        } else {
          await createBank(payload);
        }

        onSuccess();
      } catch {
        // El `onError` de la mutación ya avisó con el toast y pintó los errores
        // por campo; el diálogo sigue abierto con lo capturado.
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  const isPending = isSubmitting || isCreating || isUpdating;

  const handleReset = () => {
    if (submitLockRef.current) return;
    form.reset(defaultValues);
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
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  };
}
