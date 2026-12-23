"use client";

import { useForm } from "@tanstack/react-form";
import { useState } from "react";
import type { FormEvent } from "react";
import toast from "react-hot-toast";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";
import { useSessionCompany } from "@/src/features/workspace/hooks/useSessionCompany";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";
import { useCompanyBranches } from "../../branches/hooks/useCompanyBranches";
import { NO_BRANCH } from "../../branches/utils/branchSelectOptions";
import { useCreateWarehouse } from "./useCreateWarehouse";
import { useUpdateWarehouse } from "./useUpdateWarehouse";
import { Warehouse } from "../interfaces/warehouse.interface";
import {
  WarehouseFormSchema,
  type WarehouseFormField,
  type WarehouseFormValues,
} from "../schemas/warehouse.schema";
import { diffWarehouseValues, warehouseEditValues } from "../utils/warehouseFormValues";

interface UseWarehouseFormParams {
  onSuccess: () => void;
  warehouseToEdit?: Warehouse | null;
}

const CODE_PREFIX = "ALM-";

/**
 * Alta y edición de un almacén. Regla de los dos (EC-1160): la sucursal que se
 * ve es la que se guarda.
 *
 * El registro se toma al MONTAR: cada apertura del diálogo monta un formulario
 * nuevo (`useDialogSession` en `WarehouseList`).
 */
export function useWarehouseForm({ onSuccess, warehouseToEdit }: UseWarehouseFormParams) {
  // Sin empresa confirmada la consulta de sucursales no corre: el formulario
  // muestra el estado de la empresa en su lugar (ver `WarehouseForm`).
  const sessionCompany = useSessionCompany();
  const {
    branches,
    hasLoaded: hasLoadedBranches,
    isInitialError: isErrorBranches,
    refetch: refetchBranches,
  } = useCompanyBranches(sessionCompany.companyId);
  // Sucursal del workspace, solo si está en la lista cargada: es el valor
  // inicial del ALTA. En la edición no interviene.
  const { branchId: workspaceBranchId } = useValidWorkspaceBranchId();

  // Copia de cómo se ABRIÓ la edición (`null` en el alta): contra ella se
  // calcula qué cambió, aunque la fila se refresque a media captura.
  const [original] = useState(() =>
    warehouseToEdit
      ? { id: warehouseToEdit.id_almacen, values: warehouseEditValues(warehouseToEdit) }
      : null
  );
  const isEditing = original !== null;

  const initialValues: WarehouseFormValues = original?.values ?? {
    sucursal: workspaceBranchId ?? NO_BRANCH,
    codigo: CODE_PREFIX,
    nombre: "",
  };

  const {
    getError,
    setServerFieldError,
    setClientFieldError,
    clearClientFieldError,
    clearFieldErrors,
    replaceClientErrors,
    clearServerErrors,
    clearAllErrors,
  } = useFormFieldErrors<WarehouseFormField>();

  const { mutateAsync: createWarehouse, isPending: isCreating } =
    useCreateWarehouse(setServerFieldError);
  const { mutateAsync: updateWarehouse, isPending: isUpdating } =
    useUpdateWarehouse(setServerFieldError);

  // Valida un solo campo (usado en onBlur) con su regla del schema.
  const validateField = (
    field: WarehouseFormField,
    value: WarehouseFormValues[WarehouseFormField]
  ) => {
    const parsed = WarehouseFormSchema.shape[field].safeParse(value);
    if (parsed.success) {
      clearClientFieldError(field);
      return true;
    }
    setClientFieldError(field, parsed.error.issues[0]?.message ?? "Valor inválido");
    return false;
  };

  // Valida el formulario completo antes de enviar.
  const validateForm = (values: WarehouseFormValues) => {
    const nextErrors: Partial<Record<WarehouseFormField, string>> = {};
    WarehouseFormSchema.safeParse(values).error?.issues.forEach((issue) => {
      const field = issue.path[0] as WarehouseFormField;
      nextErrors[field] ??= issue.message;
    });
    replaceClientErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const form = useForm({
    defaultValues: initialValues,
    onSubmit: async ({ value }) => {
      clearServerErrors();
      if (!validateForm(value)) return;

      try {
        if (original) {
          const changes = diffWarehouseValues(original.values, value);
          if (Object.keys(changes).length === 0) {
            toast("No hay cambios que guardar.");
          } else {
            await updateWarehouse({ id_almacen: original.id, changes });
          }
        } else {
          await createWarehouse(value);
          form.reset(initialValues);
        }
        onSuccess();
      } catch {
        // El `onError` de la mutación ya avisó y pintó los errores por campo.
      }
    },
  });

  // En el alta, la sucursal del workspace se conoce cuando carga la lista: se
  // coloca con el campo vacío, sin pisar una elección ni borrar lo escrito.
  useLateFieldDefault({
    defaultValue: isEditing ? null : workspaceBranchId,
    empty: NO_BRANCH,
    read: () => form.getFieldValue("sucursal"),
    write: (id) => {
      form.setFieldValue("sucursal", id, { dontUpdateMeta: true });
      clearFieldErrors("sucursal");
    },
  });

  // Estado global de carga para bloquear interacción de UI.
  const isPending = isCreating || isUpdating;

  // "Limpiar": los valores con que se abrió la edición, o los iniciales del alta.
  const handleReset = () => {
    form.reset(initialValues);
    clearAllErrors();
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    isEditing,
    isPending,
    branches,
    hasLoadedBranches,
    isErrorBranches,
    refetchBranches,
    sessionCompany,
    /** Sucursal con que se abrió la edición; `NO_BRANCH` en el alta. */
    originalBranchId: original?.values.sucursal ?? NO_BRANCH,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  };
}
