"use client";

import { useForm } from "@tanstack/react-form";
import { useState } from "react";
import type { FormEvent } from "react";
import type { ZodError } from "zod";
import toast from "react-hot-toast";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { changedValues } from "@/src/utils/changedValues";
import { trimTextValues } from "@/src/utils/trimTextValues";
import { Currency } from "../interfaces/currency.interface";
import { useCreateCurrency } from "./useCreateCurrency";
import { useUpdateCurrency } from "./useUpdateCurrency";
import {
  CurrencyEditSchema,
  CurrencyFormSchema,
  type CurrencyFormField,
  type CurrencyFormValues,
} from "../schemas/currency.schema";

interface UseCurrencyFormParams {
  onSuccess: () => void;
  currencyToEdit?: Currency | null;
}

const EMPTY_VALUES: CurrencyFormValues = {
  nombre: "",
  codigo_iso: "",
  simbolo: "$",
  decimales: 2,
};

/**
 * Alta y edición de una moneda. El registro se toma al MONTAR: cada apertura del
 * diálogo monta un formulario nuevo (`useDialogSession` en `CurrencyList`).
 */
export function useCurrencyForm({ onSuccess, currencyToEdit }: UseCurrencyFormParams) {
  // Copia de cómo se ABRIÓ la edición (`null` en el alta): contra ella se calcula
  // qué cambió, aunque la lista se relea a media captura (EC-1174).
  const [original] = useState(() =>
    currencyToEdit
      ? {
          id: currencyToEdit.id,
          values: {
            nombre: currencyToEdit.nombre,
            codigo_iso: currencyToEdit.codigo_iso,
            simbolo: currencyToEdit.simbolo ?? "",
            decimales: currencyToEdit.decimales,
          } satisfies CurrencyFormValues,
        }
      : null
  );
  const isEditing = original !== null;
  const initialValues: CurrencyFormValues = original?.values ?? EMPTY_VALUES;

  const {
    getError,
    setServerFieldError,
    setClientFieldError,
    clearClientFieldError,
    clearFieldErrors,
    replaceClientErrors,
    clearServerErrors,
    clearAllErrors,
  } = useFormFieldErrors<CurrencyFormField>();

  const { mutateAsync: createCurrency, isPending: isCreating } =
    useCreateCurrency(setServerFieldError);
  const { mutateAsync: updateCurrency, isPending: isUpdating } =
    useUpdateCurrency(setServerFieldError);

  // Valida un solo campo (onBlur) usando su regla en Zod.
  const validateField = (field: CurrencyFormField, value: CurrencyFormValues[CurrencyFormField]) => {
    const parsed = CurrencyFormSchema.shape[field].safeParse(value);
    if (parsed.success) {
      clearClientFieldError(field);
      return true;
    }
    setClientFieldError(field, parsed.error.issues[0]?.message ?? "Valor inválido");
    return false;
  };

  // Pinta el primer error de cada campo.
  const showIssues = (error: ZodError) => {
    const nextErrors: Partial<Record<CurrencyFormField, string>> = {};
    error.issues.forEach((issue) => {
      nextErrors[issue.path[0] as CurrencyFormField] ??= issue.message;
    });
    replaceClientErrors(nextErrors);
  };

  // Se envía la salida del esquema, ya recortada.
  const form = useForm({
    defaultValues: initialValues,
    onSubmit: async ({ value }) => {
      clearServerErrors();

      try {
        if (original) {
          const parsed = CurrencyEditSchema.safeParse(value);
          if (!parsed.success) return showIssues(parsed.error);
          replaceClientErrors({});

          // "Sin cambios" se decide ANTES de que el servicio agregue `codigo_iso`,
          // que viaja siempre (ver `updateCurrency`): después nunca estaría vacío.
          const changes = changedValues(trimTextValues(original.values), parsed.data);
          if (Object.keys(changes).length === 0) {
            toast("No hay cambios que guardar.");
          } else {
            await updateCurrency({
              id: original.id,
              codigoIso: original.values.codigo_iso,
              changes,
            });
          }
        } else {
          const parsed = CurrencyFormSchema.safeParse(value);
          if (!parsed.success) return showIssues(parsed.error);
          replaceClientErrors({});

          await createCurrency(parsed.data);
          form.reset(EMPTY_VALUES);
        }
        onSuccess();
      } catch {
        // El `onError` de la mutación ya avisó y pintó los errores por campo.
      }
    },
  });

  // Sólo bloquea UI durante peticiones reales de red.
  const isPending = isCreating || isUpdating;

  // "Limpiar": los valores con que se abrió la edición, o los iniciales del alta.
  const handleReset = () => {
    form.reset(initialValues);
    clearAllErrors();
  };

  // Wrapper de submit para controlar eventos DOM.
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    isEditing,
    isPending,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  };
}
