"use client";

/**
 * Hook de formulario para la creación y edición de proveedores.
 *
 * Arquitectura:
 * ┌─────────────────────────────────────────────────────────────────┐
 * │  useSupplierForm                                                │
 * │  ┌─────────────┐  ┌──────────────┐  ┌──────────────────────┐   │
 * │  │ useSatInfo  │  │ useCurrencies│  │ useWorkspaceStore    │   │
 * │  │ (catálogos) │  │ (monedas)    │  │ (empresa activa)     │   │
 * │  └──────┬──────┘  └──────┬───────┘  └──────────┬───────────┘   │
 * │         │                │                       │               │
 * │         ▼                ▼                       ▼               │
 * │  ┌─────────────────────────────────────────────────────────┐    │
 * │  │              TanStack Form (useForm)                     │    │
 * │  │  - defaultValues: emptyValues / editValues              │    │
 * │  │  - onSubmit: valida → create o update según modo        │    │
 * │  └─────────────────────────────────────────────────────────┘    │
 * │                                                                  │
 * │  Expone al componente:                                          │
 * │  - form (instancia TanStack Form para form.Field)               │
 * │  - getError / clearFieldErrors / validateField                  │
 * │  - regimenesFiscales / formasPago / metodosPago / currencies    │
 * │  - isLoadingCatalogs / isPending / isEditing                    │
 * │  - formKey para forzar remount al cambiar modo                  │
 * └─────────────────────────────────────────────────────────────────┘
 */

import { useForm } from "@tanstack/react-form";
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import toast from "react-hot-toast";
import type { FormFieldError } from "../../../utils/getFieldError";
import { SupplierFormSchema, SupplierFormValues } from "../schemas/supplier.schema";
import { Supplier } from "../interfaces/supplier.interface";
import {
  buildSupplierUpdatePayload,
  emptySupplierValues,
  supplierEditValues,
  toSupplierWriteFields,
} from "../utils/supplierFormValues";
import { useSatInfo } from "../../sat/hooks/useSatInfo";
import { useCurrencies } from "../../currency/hooks/useCurrencies";
import { findLocalCurrencyId } from "@/src/features/currency/utils/currencyLookup";
import { useCatalogFieldValue } from "@/src/hooks/useCatalogFieldValue";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { useCreateSupplier } from "./useCreateSupplier";
import { useUpdateSupplier } from "./useUpdateSupplier";

interface UseSupplierFormParams {
  onSuccess: () => void;
  supplierToEdit?: Supplier | null;
  isRfcVerified?: boolean;
}

/** Clave del formulario que asigna cada campo del esquema Zod. */
type SupplierField = keyof SupplierFormValues;

const scrollToFirstValidationError = (formElement: HTMLFormElement, issuePaths: string[]) => {
  if (issuePaths.length === 0) {
    return;
  }

  // Un selector que abre un diálogo es un botón sin `name`: su contenedor lleva
  // el campo en `data-field`.
  const firstInvalidControl = Array.from(
    formElement.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>(
      "input[name], select[name], [data-field] button"
    )
  ).find((control) => {
    const field = control.name || control.closest<HTMLElement>("[data-field]")?.dataset.field;
    return !control.disabled && field !== undefined && issuePaths.includes(field);
  });

  if (!firstInvalidControl) {
    return;
  }

  firstInvalidControl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  firstInvalidControl.focus({ preventScroll: true });
};

export function useSupplierForm({ onSuccess, supplierToEdit, isRfcVerified = false }: UseSupplierFormParams) {
  // ── Referencia del formulario (scroll, reset) ──────────────────────────
  const formRef = useRef<HTMLFormElement | null>(null);

  // ── Estado de errores ───────────────────────────────────────────────────
  // Dos capas:
  //   clientErrors → validación Zod local (onBlur / onSubmit)
  //   serverErrors → errores devueltos por el backend (futuro)
  const [clientErrors, setClientErrors] = useState<
    Partial<Record<SupplierField, string>>
  >({});
  const [serverErrors, setServerErrors] = useState<
    Partial<Record<SupplierField, string>>
  >({});

  // ── Contexto de empresa activa ──────────────────────────────────────────
  // Sigue el mismo patrón que useProductForm y useCustomerForm.
  // companyId se usa como "empresa" SOLO en el payload de creación.
  const companyId = useSessionCompanyId();

  // ── Modo edición ─────────────────────────────────────────────────────────
  const isEditing = Boolean(supplierToEdit?.id);

  // ── Catálogos externos ──────────────────────────────────────────────────
  //   useSatInfo → regimenes fiscales, formas de pago, métodos de pago
  //   useCurrencies → monedas disponibles
  const { data: satInfo, isLoading: isSatInfoLoading, hasLoaded: hasLoadedSatInfo } = useSatInfo();
  const {
    data: currencies,
    isLoading: isCurrenciesLoading,
    hasLoaded: hasLoadedCurrencies,
  } = useCurrencies();

  // Memoriza cada catálogo para evitar re-renders innecesarios.
  // Los selectores del formulario consumen estos arreglos.
  const regimenesFiscales = useMemo(
    () => satInfo?.regimenes_fiscales ?? [],
    [satInfo]
  );
  const formasPago = useMemo(
    () => satInfo?.formas_pago ?? [],
    [satInfo]
  );
  const metodosPago = useMemo(
    () => satInfo?.metodos_pago ?? [],
    [satInfo]
  );
  const availableCurrencies = useMemo(() => currencies ?? [], [currencies]);

  // Indicador de carga combinado para mostrar skeletons si es necesario.
  const isLoadingCatalogs = isSatInfoLoading || isCurrenciesLoading;

  // Moneda preseleccionada al dar de alta (EC-1069): MXN si el catálogo trae
  // una sola activa. Editable; al editar manda la del proveedor.
  const localCurrencyId = findLocalCurrencyId(currencies);

  // ── Valores por defecto (modo creación) ─────────────────────────────────
  const emptyValues = useMemo<SupplierFormValues>(
    () => emptySupplierValues(localCurrencyId ?? 0),
    [localCurrencyId]
  );

  // ── Valores de edición (modo edición) ───────────────────────────────────
  // Los guardados, fijos desde que se abrió: nada que cargue después los cambia,
  // así que nada reinicia lo que el usuario ya escribió (EC-1165), y contra
  // ellos se decide qué viaja en el PATCH.
  const [editValues] = useState<SupplierFormValues>(() =>
    supplierToEdit ? supplierEditValues(supplierToEdit) : emptySupplierValues()
  );

  // ── Limpieza de errores por campo ───────────────────────────────────────
  // Se invoca en onChange del input para borrar el error tan pronto como
  // el usuario empieza a corregir el valor (UX instantánea).
  const clearFieldErrors = (field: SupplierField) => {
    setClientErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setServerErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // ── Validación por campo (onBlur) ───────────────────────────────────────
  // Usa Zod safeParse sobre la regla individual del campo (shape[field]).
  // Si falla, asigna el mensaje de error al estado local.
  const validateField = (
    field: SupplierField,
    value: SupplierFormValues[SupplierField]
  ) => {
    const fieldSchema = SupplierFormSchema.shape[field];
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

    const message =
      parsed.error.issues[0]?.message ?? "Valor inválido";
    setClientErrors((prev) => ({ ...prev, [field]: message }));
    return false;
  };

  // ── Validación completa del formulario (onSubmit) ───────────────────────
  // Itera todos los issues de Zod y construye un mapa field → mensaje.
  // Retorna { success, issuePaths } para scroll al primer error.
  const validateForm = (values: SupplierFormValues) => {
    const parsed = SupplierFormSchema.safeParse(values);
    const nextErrors: Partial<Record<SupplierField, string>> = {};
    const issuePaths: string[] = [];

    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const path = issue.path.map((segment) => String(segment)).join(".");
        if (path) {
          issuePaths.push(path);
        }
        const field = issue.path[0] as SupplierField;
        if (!field || nextErrors[field]) return;
        nextErrors[field] = issue.message;
      });
    }

    if (!isRfcVerified) {
      // Vacío, basta con pedirlo: no hay nada que verificar.
      nextErrors.rfc ??= "Debes verificar el RFC antes de continuar";
      issuePaths.push("rfc");
    }

    if (Object.keys(nextErrors).length === 0) {
      setClientErrors({});
      return { success: true as const, issuePaths: [] as string[] };
    }

    setClientErrors(nextErrors);
    return { success: false as const, issuePaths };
  };

  // ── Adaptador de errores del backend hacia estado local ────────────────
  const setHookError = ((field: SupplierField, error: { message?: string }) => {
    if (!error?.message) {
      return;
    }
    setServerErrors((prev) => ({ ...prev, [field]: error.message as string }));
  }) as never;

  const { mutateAsync: createSupplier, isPending: isCreating } = useCreateSupplier({
    setError: setHookError,
  });
  const { mutateAsync: updateSupplier, isPending: isUpdating } = useUpdateSupplier(setHookError);

  // ── Obtención de error para un campo ────────────────────────────────────
  // Server errors tienen prioridad sobre client errors (el backend
  // puede devolver validaciones adicionales que deben mostrarse).
  const getError = (
    field: SupplierField
  ): FormFieldError | undefined => {
    const message = serverErrors[field] ?? clientErrors[field];
    return message ? ({ message } as FormFieldError) : undefined;
  };

  // ── Núcleo del formulario TanStack Form ─────────────────────────────────
  const form = useForm({
    defaultValues: isEditing ? editValues : emptyValues,
    onSubmit: async ({ value }) => {
      // 1. Limpia errores del servidor de envíos anteriores.
      setServerErrors({});

      // 2. Valida todo el formulario contra el esquema Zod.
      const validationResult = validateForm(value);
      if (!validationResult.success) {
        if (formRef.current) {
          requestAnimationFrame(() => {
            if (!formRef.current) {
              return;
            }
            scrollToFirstValidationError(formRef.current, validationResult.issuePaths);
          });
        }
        return;
      }

      // 3. Arma el cuerpo. Sin "empresa": la edición la omite (el backend
      //    conserva la guardada) y solo el alta la añade, desde la sesión y no
      //    desde el formulario. Sin "codigo": lo genera el backend.
      try {
        // 4. Edición: PATCH solo con lo que cambió desde que se abrió. NO se
        //    resetea el formulario; se notifica al padre.
        if (isEditing && supplierToEdit) {
          const changes = buildSupplierUpdatePayload(editValues, value);
          if (Object.keys(changes).length === 0) {
            toast("No hay cambios que guardar.");
          } else {
            await updateSupplier({ id: supplierToEdit.id, changes });
          }
          onSuccess();
          return;
        }

        // 5. Alta.
        await createSupplier({ ...toSupplierWriteFields(value), empresa: companyId! });
      } catch {
        // El `onError` de la mutación ya avisó y pintó los errores por campo.
        return;
      }

      // 6. Resetea el formulario a valores iniciales (solo en creación).
      form.reset(emptyValues);
      setClientErrors({});
      setServerErrors({});

      // 7. Notifica al componente padre (cierra el modal).
      onSuccess();
    },
  });

  // Al editar, un valor que su catálogo ya no trae se vacía, solo en ese campo,
  // y el esquema pide elegir otro.
  const regimenValue = useCatalogFieldValue({
    availableIds:
      isEditing && hasLoadedSatInfo ? regimenesFiscales.map((item) => item.id_sat_regimen_fiscal) : null,
    read: () => form.getFieldValue("sat_regimen_fiscal"),
    write: (id) => form.setFieldValue("sat_regimen_fiscal", id, { dontUpdateMeta: true }),
  });
  const formaPagoValue = useCatalogFieldValue({
    availableIds: isEditing && hasLoadedSatInfo ? formasPago.map((item) => item.id_sat_forma_pago) : null,
    read: () => form.getFieldValue("sat_forma_pago"),
    write: (id) => form.setFieldValue("sat_forma_pago", id, { dontUpdateMeta: true }),
  });
  const metodoPagoValue = useCatalogFieldValue({
    availableIds: isEditing && hasLoadedSatInfo ? metodosPago.map((item) => item.id_sat_metodo_pago) : null,
    read: () => form.getFieldValue("sat_metodo_pago"),
    write: (id) => form.setFieldValue("sat_metodo_pago", id, { dontUpdateMeta: true }),
  });
  const currencyValue = useCatalogFieldValue({
    availableIds: isEditing && hasLoadedCurrencies ? availableCurrencies.map((item) => item.id) : null,
    read: () => form.getFieldValue("moneda"),
    write: (id) => form.setFieldValue("moneda", id, { dontUpdateMeta: true }),
  });

  // El catálogo de monedas puede llegar después de montar: en el alta, la
  // moneda se coloca con el campo vacío, una vez, sin pisar una elección.
  useLateFieldDefault({
    defaultValue: isEditing ? null : localCurrencyId,
    empty: 0,
    read: () => form.getFieldValue("moneda"),
    write: (id) => form.setFieldValue("moneda", id, { dontUpdateMeta: true }),
  });

  // ── Estado de carga del submit ──────────────────────────────────────────
  const isPending = isCreating || isUpdating;

  // ── Reset manual ────────────────────────────────────────────────────────
  // Limpia errores, resetea valores y hace scroll suave al inicio del form.
  // - creación: vuelve a emptyValues
  // - edición: vuelve a los valores cargados del proveedor (editValues)
  const handleReset = () => {
    form.reset(isEditing ? editValues : emptyValues);
    regimenValue.reapply();
    formaPagoValue.reapply();
    metodoPagoValue.reapply();
    currencyValue.reapply();
    setClientErrors({});
    setServerErrors({});
    setTimeout(() => {
      formRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 0);
  };

  // ── Submit handler del DOM ──────────────────────────────────────────────
  // Previene el comportamiento nativo y delega en TanStack Form.
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  // ── Clave para forzar remount al cambiar entre creación/edición ─────────
  const formKey = isEditing
    ? `supplier-edit-${supplierToEdit?.id ?? "ready"}`
    : "supplier-new";

  return {
    // Instancia de TanStack Form (para usar <form.Field> en el JSX)
    form,
    formRef,
    formKey,

    // Modo del formulario
    isEditing,
    supplierToEdit,

    // Utilidades de errores y validación
    getError,
    clearFieldErrors,
    validateField,

    // Catálogos externos para los selectores
    regimenesFiscales,
    formasPago,
    metodosPago,
    availableCurrencies,
    isLoadingCatalogs,

    // Estado del formulario
    isPending,

    // Handlers
    handleFormSubmit,
    handleReset,
  };
}
