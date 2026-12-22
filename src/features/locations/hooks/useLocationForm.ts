"use client";

import { useForm } from "@tanstack/react-form";
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { FormFieldError } from "../../../utils/getFieldError";
import { LocationFormSchema, LocationFormValues } from "../schemas/location.schema";
import { useCreateLocation } from "./useCreateLocation";
import { useUpdateLocation } from "./useUpdateLocation";
import { useWarehouses } from "../../warehouses/hooks/useWarehouses";
import { useBranchWarehouseDefault } from "../../warehouses/hooks/useBranchWarehouseDefault";
import toast from "react-hot-toast";
import { changedValues } from "@/src/utils/changedValues";
import { useCatalogFieldValue } from "@/src/hooks/useCatalogFieldValue";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";
import { Location } from "../interfaces/location.interface";
import { EMPTY_LOCATION_VALUES, locationEditValues } from "../utils/locationFormValues";

interface UseLocationFormParams {
  onSuccess: () => void;
  locationToEdit?: Location | null;
}

type LocationFormField = keyof LocationFormValues;

/**
 * Alta y edición de una ubicación. El registro se toma al MONTAR: cada apertura
 * del diálogo monta un formulario nuevo (`useDialogSession` en `LocationList`).
 */
export function useLocationForm({ onSuccess, locationToEdit }: UseLocationFormParams) {
  // Carga almacenes para construir catálogo y prerequisitos.
  const {
    data: loadedWarehouses,
    isInitialError: isWarehousesError,
    error: warehousesError,
  } = useWarehouses();
  const isLoadingWarehouses = !loadedWarehouses && !isWarehousesError;

  // Mantiene el mismo filtro de almacenes activos usado por el formulario original.
  const activeWarehouses = useMemo(
    () => (loadedWarehouses ?? []).filter((warehouse) => warehouse.estatus === "ACTIVO"),
    [loadedWarehouses]
  );

  // Solo faltan almacenes si la lista ya cargó sin ninguno activo: mientras
  // carga o si falló no se sabe (mismo criterio que `useProductForm`).
  const missingItems =
    loadedWarehouses && activeWarehouses.length === 0 ? ["Almacenes activos"] : [];

  // Detecta modo edición con base en la entidad recibida.
  const isEditing = Boolean(locationToEdit?.id_ubicacion);

  // Conserva referencia del formulario para scroll al limpiar.
  const formRef = useRef<HTMLFormElement | null>(null);

  // Separa errores locales y de servidor para mantener mensajes por campo.
  const [clientErrors, setClientErrors] = useState<Partial<Record<LocationFormField, string>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<LocationFormField, string>>>({});

  // Replica estado local de carga del formulario original.
  const [isLoading, setIsLoading] = useState(false);

  // Almacén preseleccionado al crear (EC-1069): el último usado al crear una
  // ubicación, si sigue activo en la sucursal; si no, el único almacén activo
  // de la sucursal. Editable; al editar manda el de la ubicación (y editar no
  // cambia lo recordado).
  const { defaultId: branchWarehouseId, remember: rememberWarehouse } =
    useBranchWarehouseDefault("location");

  // Define valores base de creación (con el almacén preseleccionado, para que
  // "Limpiar" y la captura siguiente arranquen con él).
  const emptyValues = useMemo<LocationFormValues>(
    () => ({ ...EMPTY_LOCATION_VALUES, almacen: branchWarehouseId ?? 0 }),
    [branchWarehouseId]
  );

  // Valores de la edición, fijos desde que se abrió: nada que cargue después
  // los cambia, así que nada reinicia lo que el usuario ya escribió (EC-1165).
  const [editValues] = useState<LocationFormValues>(() => locationEditValues(locationToEdit));

  // Traduce errores de mutaciones al estado de errores por campo.
  const setHookError = (field: LocationFormField, error: { message?: string }) => {
    if (!error?.message) {
      return;
    }
    setServerErrors((prev) => ({ ...prev, [field]: error.message as string }));
  };

  const { mutateAsync: createLocation, isPending: isCreating } = useCreateLocation(setHookError);
  const { mutateAsync: updateLocation, isPending: isUpdating } = useUpdateLocation(setHookError);

  // Limpia errores de un campo cuando cambia su valor.
  const clearFieldErrors = (field: LocationFormField) => {
    setClientErrors((prev) => {
      if (!(field in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setServerErrors((prev) => {
      if (!(field in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // Valida un campo puntual en blur con su regla del schema.
  const validateField = (field: LocationFormField, value: LocationFormValues[LocationFormField]) => {
    const fieldSchema = LocationFormSchema.shape[field];
    const parsed = fieldSchema.safeParse(value);

    if (parsed.success) {
      setClientErrors((prev) => {
        if (!(field in prev)) {
          return prev;
        }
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

  // Ejecuta validación completa antes de enviar mutaciones.
  const validateForm = (values: LocationFormValues) => {
    const parsed = LocationFormSchema.safeParse(values);
    if (parsed.success) {
      setClientErrors({});
      return true;
    }

    const nextErrors: Partial<Record<LocationFormField, string>> = {};
    parsed.error.issues.forEach((issue) => {
      const field = issue.path[0] as LocationFormField;
      if (!field || nextErrors[field]) {
        return;
      }
      nextErrors[field] = issue.message;
    });

    setClientErrors(nextErrors);
    return false;
  };

  // Prioriza error servidor y conserva contrato visual de componentes.
  const getError = (field: LocationFormField) => {
    const message = serverErrors[field] ?? clientErrors[field];
    return message ? ({ message } as FormFieldError) : undefined;
  };

  // Centraliza submit para crear/editar conservando flujo original.
  const form = useForm({
    defaultValues: isEditing ? editValues : emptyValues,
    onSubmit: async ({ value }) => {
      setServerErrors({});

      if (!validateForm(value)) {
        return;
      }

      setIsLoading(true);
      try {
        if (isEditing && locationToEdit) {
          const changes = changedValues(editValues, value);
          if (Object.keys(changes).length === 0) {
            toast("No hay cambios que guardar.");
          } else {
            try {
              await updateLocation({ id_ubicacion: locationToEdit.id_ubicacion, changes });
            } catch {
              // El `onError` de la mutación ya avisó y pintó los errores por campo.
              return;
            }
          }
        } else {
          await createLocation(value);
          // Se recuerda solo tras un alta guardada.
          form.reset({ ...emptyValues, almacen: rememberWarehouse(value.almacen) ?? 0 });
        }
        onSuccess();
      } finally {
        setIsLoading(false);
      }
    },
  });

  // Al editar, un almacén que ya no está activo se vacía, solo en ese campo.
  const { reapply: reapplyWarehouse } = useCatalogFieldValue({
    availableIds:
      isEditing && loadedWarehouses
        ? activeWarehouses.map((warehouse) => warehouse.id_almacen)
        : null,
    read: () => form.getFieldValue("almacen"),
    write: (id) => form.setFieldValue("almacen", id, { dontUpdateMeta: true }),
  });

  // El almacén por defecto llega cuando cargan la sucursal y los almacenes:
  // al crear, se coloca con el campo vacío, una vez, sin pisar una elección.
  useLateFieldDefault({
    defaultValue: isEditing ? null : branchWarehouseId,
    empty: 0,
    read: () => form.getFieldValue("almacen"),
    write: (id) => form.setFieldValue("almacen", id, { dontUpdateMeta: true }),
  });

  // Expone estado de bloqueo igual al comportamiento previo.
  const isPending = isCreating || isUpdating || isLoading;

  // Limpia formulario, errores y realiza scroll suave al inicio.
  const handleReset = () => {
    form.reset(isEditing ? editValues : emptyValues);
    reapplyWarehouse();
    setClientErrors({});
    setServerErrors({});
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  // Encapsula submit DOM para delegar en TanStack Form.
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  // Define key estable para remount entre creación y edición.
  const formKey = isEditing ? `location-edit-${locationToEdit?.id_ubicacion ?? "ready"}` : "location-new";

  return {
    form,
    formRef,
    formKey,
    isPending,
    isEditing,
    isLoadingWarehouses,
    isWarehousesError,
    warehousesError,
    activeWarehouses,
    missingItems,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  };
}
