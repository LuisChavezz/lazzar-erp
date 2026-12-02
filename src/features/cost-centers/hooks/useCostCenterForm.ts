"use client";

import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import {
  CostCenterFormSchema,
  createEmptyCostCenterForm,
  type CostCenterFormField,
  type CostCenterFormValues,
} from "../schemas/cost-center.schema";
import type {
  CostCenter,
  CostCenterCreate,
} from "../interfaces/cost-center.interface";
import { useCreateCostCenter } from "./useCreateCostCenter";
import { useUpdateCostCenter } from "./useUpdateCostCenter";

interface UseCostCenterFormParams {
  onSuccess: () => void;
  centroToEdit?: CostCenter | null;
  /**
   * Candado del envío, del diálogo: se toma de forma síncrona al enviar (antes
   * de la validación) y se suelta al terminar. El diálogo lo lee para no
   * cerrarse a media petición (`runWithSubmitLock`).
   */
  submitLockRef: RefObject<boolean>;
}

/**
 * Valores del formulario a partir del centro en edición. `descripcion` es
 * nullable en el modelo y el `<textarea>` necesita un string, así que el `null`
 * se colapsa a `""`; el camino de vuelta lo hace el payload. `codigo` puede
 * llegar vacío en registros antiguos: se muestra tal cual y el esquema pedirá
 * capturarlo.
 */
const valuesFromCentro = (centro: CostCenter): CostCenterFormValues => ({
  codigo: centro.codigo ?? "",
  nombre: centro.nombre ?? "",
  descripcion: centro.descripcion ?? "",
});

/**
 * Formulario de alta y edición de un centro de costo.
 *
 * Errores de cliente (Zod) y de servidor (el 400 por campo) con
 * `useFormFieldErrors`: gana el del servidor y editar el campo limpia los dos.
 *
 * NO sincroniza valores con un efecto: quien lo monta le pasa un `key` por
 * apertura (`useDialogSession`), así que cada registro arranca de cero.
 */
export function useCostCenterForm({
  onSuccess,
  centroToEdit,
  submitLockRef,
}: UseCostCenterFormParams) {
  const isEditing = Boolean(centroToEdit?.id);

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
  } = useFormFieldErrors<CostCenterFormField>();

  const [defaultValues] = useState<CostCenterFormValues>(() =>
    centroToEdit ? valuesFromCentro(centroToEdit) : createEmptyCostCenterForm(),
  );

  const { mutateAsync: createCentro, isPending: isCreating } =
    useCreateCostCenter(setServerFieldError);
  const { mutateAsync: updateCentro, isPending: isUpdating } =
    useUpdateCostCenter(setServerFieldError);

  /** Valida UN campo (en blur) contra su propio esquema. */
  const validateField = (
    field: CostCenterFormField,
    value: CostCenterFormValues[CostCenterFormField],
  ) => {
    const parsed = CostCenterFormSchema.shape[field].safeParse(value);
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

      const parsed = CostCenterFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Partial<Record<CostCenterFormField, string>> = {};
        parsed.error.issues.forEach((issue) => {
          const field = issue.path[0] as CostCenterFormField;
          if (field && !nextErrors[field]) nextErrors[field] = issue.message;
        });
        replaceClientErrors(nextErrors);
        scrollToFirstValidationError(formRef.current, Object.keys(nextErrors));
        return;
      }
      replaceClientErrors({});

      setIsSubmitting(true);
      try {
        // `trim` antes de mayusculizar el código: así " cc-01 " y "CC-01" son
        // el mismo valor de cara a la unicidad del backend. `nombre` no se
        // fuerza a mayúsculas: es texto descriptivo.
        const descripcion = parsed.data.descripcion.trim();
        const payload: CostCenterCreate = {
          codigo: parsed.data.codigo.trim().toUpperCase(),
          nombre: parsed.data.nombre.trim(),
          descripcion: descripcion ? descripcion : null,
        };

        if (isEditing && centroToEdit) {
          await updateCentro({ id: centroToEdit.id, ...payload });
        } else {
          await createCentro(payload);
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
