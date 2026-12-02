"use client";

import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import {
  ChartOfAccountFormSchema,
  createEmptyChartOfAccountForm,
  type ChartOfAccountFormField,
  type ChartOfAccountFormValues,
} from "../schemas/chart-of-account.schema";
import type {
  CuentaContable,
  CuentaContableCreate,
} from "../interfaces/chart-of-account.interface";
import { useCreateChartOfAccount } from "./useCreateChartOfAccount";
import { useUpdateChartOfAccount } from "./useUpdateChartOfAccount";

interface UseChartOfAccountFormParams {
  onSuccess: () => void;
  cuentaToEdit?: CuentaContable | null;
  /**
   * Candado del envío, del diálogo: se toma de forma síncrona al enviar (antes
   * de la validación) y se suelta al terminar. El diálogo lo lee para no
   * cerrarse a media petición (`runWithSubmitLock`).
   */
  submitLockRef: RefObject<boolean>;
}

/**
 * Valores del formulario a partir de la cuenta en edición. `nivel` viaja como
 * TEXTO en el formulario (ver el esquema) y `codigo` puede llegar vacío en
 * registros antiguos: se muestra tal cual y el esquema pedirá capturarlo.
 */
const valuesFromCuenta = (cuenta: CuentaContable): ChartOfAccountFormValues => ({
  codigo: cuenta.codigo ?? "",
  nombre: cuenta.nombre ?? "",
  tipo: cuenta.tipo,
  nivel: String(cuenta.nivel ?? 1),
  acepta_movimientos: cuenta.acepta_movimientos,
});

/**
 * Formulario de alta y edición de una cuenta contable.
 *
 * Errores de cliente (Zod) y de servidor (el 400 por campo) con
 * `useFormFieldErrors`: gana el del servidor y editar el campo limpia los dos.
 *
 * NO sincroniza valores con un efecto: quien lo monta le pasa un `key` por
 * apertura (`useDialogSession`), así que cada registro arranca de cero.
 */
export function useChartOfAccountForm({
  onSuccess,
  cuentaToEdit,
  submitLockRef,
}: UseChartOfAccountFormParams) {
  const isEditing = Boolean(cuentaToEdit?.id);

  const formRef = useRef<HTMLFormElement | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    getError,
    setServerFieldError,
    setClientFieldError,
    clearClientFieldError,
    clearFieldErrors,
    replaceClientErrors,
    clearServerErrors,
    clearAllErrors,
  } = useFormFieldErrors<ChartOfAccountFormField>();

  // `useState` con inicializador: una sola instancia estable de los valores
  // iniciales, sin memoización manual (el React Compiler está activo).
  const [defaultValues] = useState<ChartOfAccountFormValues>(() =>
    cuentaToEdit ? valuesFromCuenta(cuentaToEdit) : createEmptyChartOfAccountForm(),
  );

  const { mutateAsync: createCuenta, isPending: isCreating } =
    useCreateChartOfAccount(setServerFieldError);
  const { mutateAsync: updateCuenta, isPending: isUpdating } =
    useUpdateChartOfAccount(setServerFieldError);

  /** Valida UN campo (en blur) contra su propio esquema. */
  const validateField = (
    field: ChartOfAccountFormField,
    value: ChartOfAccountFormValues[ChartOfAccountFormField],
  ) => {
    const parsed = ChartOfAccountFormSchema.shape[field].safeParse(value);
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

      const parsed = ChartOfAccountFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Partial<Record<ChartOfAccountFormField, string>> = {};
        parsed.error.issues.forEach((issue) => {
          const field = issue.path[0] as ChartOfAccountFormField;
          if (field && !nextErrors[field]) nextErrors[field] = issue.message;
        });
        replaceClientErrors(nextErrors);
        // Todos los campos son de primer nivel, así que la llave del error ya es
        // el `name` del control en el DOM.
        scrollToFirstValidationError(formRef.current, Object.keys(nextErrors));
        return;
      }
      replaceClientErrors({});

      setIsSubmitting(true);
      try {
        // `empresa` NO se envía (la resuelve el backend) y `cuenta_padre`
        // tampoco: al ser PATCH, omitirlo es lo que CONSERVA el padre que la
        // cuenta ya tuviera. `activo` se administra desde la fila.
        const payload: CuentaContableCreate = {
          codigo: parsed.data.codigo.trim().toUpperCase(),
          nombre: parsed.data.nombre.trim(),
          tipo: parsed.data.tipo,
          nivel: Number(parsed.data.nivel),
          acepta_movimientos: parsed.data.acepta_movimientos,
        };

        if (isEditing && cuentaToEdit) {
          await updateCuenta({ id: cuentaToEdit.id, ...payload });
        } else {
          await createCuenta(payload);
        }

        onSuccess();
      } catch {
        // Los errores de campo ya se pintaron y el toast salió desde la
        // mutación. Se captura para NO cerrar el diálogo: el usuario tiene que
        // ver el aviso bajo el campo (p. ej. el código duplicado).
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
