"use client";

import { useForm } from "@tanstack/react-form";
import { useFormSubmitLock } from "@/src/hooks/useFormSubmitLock";
import { useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import {
  CustomerFormFields,
  CustomerFormSchema,
  CustomerFormValues,
  getCustomerCodigoPostalError,
} from "../schemas/customer.schema";
import { Customer, CustomerCreate } from "../interfaces/customer.interface";
import { useCreateCustomer } from "./useCreateCustomer";
import { useUpdateCustomer } from "./useUpdateCustomer";
import { customerFieldErrorMessage, getCustomerFormFields } from "./customerErrorMessages";
import {
  buildCustomerUpdatePayload,
  customerToFormValues,
  normalizeRfc,
  toCustomerWriteFields,
} from "../utils/customerWritePayload";
import { regimenRfcFormState } from "../utils/regimenAppliesToRfc";
import { useSessionCompany } from "@/src/features/workspace/hooks/useSessionCompany";
import { useSatInfo } from "../../sat/hooks/useSatInfo";
import { getSessionCompanyBlockMessage } from "@/src/features/workspace/utils/sessionCompanyMessages";

interface UseCustomerFormParams {
  onSuccess?: () => void;
  onCreated?: (customer: Customer) => void;
  /**
   * Cliente a editar, LEÍDO EN ESTA APERTURA (`GET /terceros/clientes/{id}/`,
   * ver `CustomerEditForm`): es la base contra la que se calcula qué cambió.
   * Nunca una fila del listado, que puede llevar minutos en caché.
   */
  customerToEdit?: Customer | null;
  invalidateOrderOnboarding?: boolean;
  isRfcVerified?: boolean;
  /**
   * El guardado rechazó el campo `rfc`: la verificación previa ya no vale y la
   * vista debe soltar su estado verde para que se corrija el RFC.
   */
  onServerRfcError?: () => void;
  /**
   * `true` solo en el formulario del módulo de clientes. Las altas rápidas
   * (cotización, accesos rápidos) no capturan crédito y no lo envían: el
   * backend lo deja en 0.
   */
  includeCredit?: boolean;
}

type CustomerFormField = keyof CustomerFormValues;

type NormalizedCustomerFormValues = Omit<
  CustomerFormValues,
  "telefono" | "correo"
> & {
  telefono: string;
  correo: string;
};

const normalizeOptionalCustomerFields = (
  values: CustomerFormValues
): NormalizedCustomerFormValues => ({
  ...values,
  telefono: values.telefono ?? "",
  correo: values.correo ?? "",
});

// Estado base del formulario para modo creación.
// También sirve como fallback cuando no existe cliente en edición.
export const emptyValues: CustomerFormValues = {
  razon_social: "",
  nombre: "",
  telefono: "",
  correo: "",
  rfc: "",
  direccion_fiscal: "",
  colonia: "",
  codigo_postal: "",
  ciudad: "",
  estado: "",
  numero_exterior: "",
  numero_interior: "",
  delegacion: "",
  curp: "",
  sat_regimen_fiscal: 0,
  sat_uso_cfdi: 0,
  // Vacíos y no "0"/"0.00": el placeholder ya muestra el cero y así no hay que
  // borrar nada para capturar. Se envían como 0 (ver `toCreditPayload`).
  dias_credito: "",
  limite_credito: "",
};

export function useCustomerForm({
  onSuccess,
  onCreated,
  customerToEdit,
  invalidateOrderOnboarding = false,
  isRfcVerified = false,
  onServerRfcError,
  includeCredit = false,
}: UseCustomerFormParams) {
  // Contexto de empresa activa y catálogos SAT requeridos por el formulario.
  const sessionCompany = useSessionCompany();
  const { data: satInfo, isLoading: isSatInfoLoading } = useSatInfo();
  const isEditing = Boolean(customerToEdit?.id);
  const formRef = useRef<HTMLFormElement>(null);
  // Marca de SALIDA del candado de envío (`useFormSubmitLock`): tras un
  // guardado correcto quien monta el formulario cierra su diálogo, pero el
  // formulario sigue montado durante la animación de salida; con ella, ningún
  // envío en ese hueco repite el POST/PATCH.
  const leavingRef = useRef(false);

  const [clientErrors, setClientErrors] = useState<Partial<Record<CustomerFormField, string>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<CustomerFormField, string>>>({});
  // Error de régimen vs. RFC (EC-1119), aparte de `clientErrors`: editar el RFC
  // borra solo este y deja los demás errores de `sat_regimen_fiscal`.
  const [regimenRfcError, setRegimenRfcError] = useState<string | null>(null);
  // Rechazo del guardado que no es de ningún campo (p.ej. Facturama no aceptó el
  // cliente): va en un banner junto a los botones.
  const [formError, setFormError] = useState<string | null>(null);

  const regimenesFiscales = useMemo(() => satInfo?.regimenes_fiscales ?? [], [satInfo]);
  const usosCfdi = useMemo(() => satInfo?.usos_cfdi ?? [], [satInfo]);

  // Valores con que se abre la edición: el cliente leído en esta apertura, con
  // los catálogos SAT normalizados para no seleccionar ids inexistentes. Son
  // también la base del PATCH (`buildCustomerUpdatePayload`).
  const editValues = useMemo<CustomerFormValues>(
    () =>
      customerToEdit
        ? customerToFormValues(customerToEdit, {
            regimenes: new Set(regimenesFiscales.map((item) => item.id_sat_regimen_fiscal)),
            usosCfdi: new Set(usosCfdi.map((item) => item.id_sat_uso_cfdi)),
          })
        : emptyValues,
    [customerToEdit, regimenesFiscales, usosCfdi]
  );

  // Régimen vs. tipo de persona del RFC (EC-1119): validación, aviso y opción
  // guardada salen de la misma regla, con `editValues` como base de la edición.
  const getRegimenRfcState = (values: Pick<CustomerFormValues, "rfc" | "sat_regimen_fiscal">) =>
    regimenRfcFormState({ isEditing, values, editValues, regimenes: regimenesFiscales });

  // Adaptador de errores del backend (hooks de mutación) hacia estado local de errores.
  const setHookError = (field: CustomerFormField, message: string) => {
    setServerErrors((prev) => ({ ...prev, [field]: message }));
    if (field === "rfc") {
      onServerRfcError?.();
    }
  };

  const formFields = getCustomerFormFields(includeCredit);
  const { mutateAsync: createCustomer, isPending: isCreating } = useCreateCustomer({
    setError: setHookError,
    onFormError: setFormError,
    formFields,
    invalidateOrderOnboarding,
  });
  const { mutateAsync: updateCustomer, isPending: isUpdating } = useUpdateCustomer({
    setError: setHookError,
    onFormError: setFormError,
    formFields,
  });

  // Limpia errores locales de un campo específico. Editar cualquier campo
  // también retira el banner: el rechazo que mostraba puede ya no aplicar.
  const clearFieldErrors = (field: CustomerFormField) => {
    setFormError(null);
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
    if (field === "sat_regimen_fiscal") setRegimenRfcError(null);
  };

  // El RFC cambió: el error de régimen vs. RFC deja de valer (se recalcula al
  // guardar; mientras, el aviso bajo el select usa el RFC nuevo). Un error del
  // backend en `sat_regimen_fiscal` no se toca.
  const clearRegimenRfcError = () => setRegimenRfcError(null);

  // Validación completa (onSubmit) con Zod para frenar envío inválido.
  const validateForm = (values: CustomerFormValues) => {
    const parsed = CustomerFormSchema.safeParse(values);
    const nextErrors: Partial<Record<CustomerFormField, string>> = {};
    const issuePaths: string[] = [];

    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => {
        const path = issue.path.map((segment) => String(segment)).join(".");
        if (path) {
          issuePaths.push(path);
        }
        const field = issue.path[0] as CustomerFormField;
        if (!field || nextErrors[field]) {
          return;
        }
        nextErrors[field] = issue.message;
      });
    }

    // El alta siempre exige verificar; la edición, solo si el RFC cambió: el
    // guardado ya aceptó el que tiene.
    const rfcChanged =
      !isEditing || normalizeRfc(values.rfc) !== normalizeRfc(customerToEdit?.rfc ?? "");
    if (rfcChanged && !isRfcVerified) {
      nextErrors.rfc = "Debes verificar el RFC antes de continuar";
      issuePaths.push("rfc");
    }

    // Régimen vs. tipo de persona del RFC (EC-1119), con el alcance del backend:
    // en el alta siempre; en la edición solo si cambió el RFC o el régimen
    // respecto a como se abrió, para no frenar a un cliente con datos viejos.
    const regimenError = nextErrors.sat_regimen_fiscal ? null : getRegimenRfcState(values).error;
    setRegimenRfcError(regimenError);
    if (regimenError) {
      issuePaths.push("sat_regimen_fiscal");
    }

    if (Object.keys(nextErrors).length === 0 && !regimenError) {
      setClientErrors({});
      return { success: true as const, issuePaths: [] as string[] };
    }

    setClientErrors(nextErrors);
    return { success: false as const, issuePaths };
  };

  const getError = (field: CustomerFormField) => {
    const message = customerFieldErrorMessage(
      { server: serverErrors, client: clientErrors, regimenRfc: regimenRfcError },
      field
    );
    return message ? ({ message } as never) : undefined;
  };

  // TanStack Form centraliza estado y submit.
  // Aquí se decide creación/edición y se ejecutan mutaciones.
  const form = useForm({
    defaultValues: isEditing ? editValues : emptyValues,
    onSubmit: async ({ value }) => {
      setServerErrors({});
      setFormError(null);
      const normalizedValues = normalizeOptionalCustomerFields(value);

      const validationResult = validateForm(normalizedValues);
      if (!validationResult.success) {
        scrollToFirstValidationError(formRef.current, validationResult.issuePaths);
        return;
      }

      if (sessionCompany.status !== "ready") {
        toast.error(getSessionCompanyBlockMessage(sessionCompany.status), { id: "customer-sin-empresa" });
        return;
      }

      if (isEditing && customerToEdit) {
        // PATCH con solo lo que cambió respecto a como se abrió el formulario:
        // lo que otra persona guardó mientras tanto en los demás campos se
        // conserva. Sin cambios va `{}` (ver `buildCustomerUpdatePayload`).
        const changes = buildCustomerUpdatePayload(normalizedValues, editValues, { includeCredit });

        let updatedCustomer: Customer;
        try {
          updatedCustomer = await updateCustomer({ id: Number(customerToEdit.id), changes });
        } catch {
          // `useUpdateCustomer` ya avisó (toast, errores por campo y banner).
          return;
        }

        if (!updatedCustomer) {
          return;
        }

        if (onCreated || onSuccess) leavingRef.current = true;
        onCreated?.(updatedCustomer);
        onSuccess?.();
        return;
      }

      const { dias_credito, limite_credito, ...rest } = toCustomerWriteFields(normalizedValues);
      const createPayload: CustomerCreate = {
        empresa: sessionCompany.companyId,
        ...rest,
        ...(includeCredit ? { dias_credito, limite_credito } : {}),
      };

      let createdCustomer: Customer;
      try {
        createdCustomer = await createCustomer(createPayload);
      } catch {
        // `useCreateCustomer` ya avisó (toast, errores por campo y banner).
        return;
      }

      if (!createdCustomer) {
        return;
      }

      // Quien monta el formulario cierra su diálogo: el formulario se desmonta
      // al terminar la animación y no hace falta vaciarlo. Vaciarlo antes
      // dejaba el correo en blanco y el aviso de Facturama parpadeaba en el
      // diálogo que se cerraba. Sin quien lo cierre, se vacía para otra alta.
      const leaving = Boolean(onCreated || onSuccess);
      if (leaving) leavingRef.current = true;
      onCreated?.(createdCustomer);
      if (!leaving) {
        form.reset(emptyValues);
        setClientErrors({});
        setServerErrors({});
        setRegimenRfcError(null);
      }
      onSuccess?.();
    },
  });

  // Candado del envío (EC-753): se toma de forma SÍNCRONA antes de validar,
  // así un Enter + clic (o dos clics en el mismo tick) mandan un solo POST/PATCH.
  // `isPending` de la mutación llega un render tarde y solo sirve para pintar.
  const { handleFormSubmit, isSubmitLocked, isFormSubmitting } = useFormSubmitLock(form, {
    leavingRef,
  });
  // Para pintar ("Guardando...", campos deshabilitados): también mientras se
  // valida, antes de que la mutación arranque.
  const isPending = isCreating || isUpdating || isFormSubmitting;

  // Error de un campo según su schema Zod y, para el CP, según el RFC que el
  // formulario tiene en ese momento.
  const getFieldMessage = (
    field: CustomerFormField,
    value: CustomerFormValues[CustomerFormField]
  ): string | null => {
    const parsed = CustomerFormFields[field].safeParse(value);
    if (!parsed.success) {
      return parsed.error.issues[0]?.message ?? "Valor inválido";
    }
    if (field === "codigo_postal") {
      return getCustomerCodigoPostalError({ ...form.state.values, codigo_postal: String(parsed.data) });
    }
    return null;
  };

  // Validación por campo (onBlur).
  const validateField = (field: CustomerFormField, value: CustomerFormValues[CustomerFormField]) => {
    const message = getFieldMessage(field, value);
    if (!message) {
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
    setClientErrors((prev) => ({ ...prev, [field]: message }));
    return false;
  };

  // Cambiar el RFC puede volver válido (o inválido) el CP ya capturado: se
  // revalida con el RFC nuevo. Un CP vacío se deja en paz para no adelantar el
  // "Requerido" a quien aún no llega a ese campo.
  const revalidateCodigoPostal = () => {
    const codigoPostal = form.state.values.codigo_postal;
    if (!codigoPostal) {
      return;
    }
    clearFieldErrors("codigo_postal");
    validateField("codigo_postal", codigoPostal);
  };

  // Limpieza/restablecimiento manual:
  // - creación: vuelve a emptyValues
  // - edición: vuelve a los valores cargados del cliente (editValues)
  const handleReset = () => {
    // Con un envío en curso (o ya guardado y saliendo) no se toca el formulario.
    if (isSubmitLocked()) return;
    form.reset(isEditing ? editValues : emptyValues);
    setClientErrors({});
    setServerErrors({});
    setRegimenRfcError(null);
    setFormError(null);
    toast.success(isEditing ? "Cliente restablecido correctamente" : "Formulario limpiado correctamente");
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  const handleTextChange = (field: CustomerFormField, value: string, onChange: (next: string) => void) => {
    onChange(value);
    clearFieldErrors(field);
  };

  const handleNumberChange = (field: CustomerFormField, value: number, onChange: (next: number) => void) => {
    onChange(value);
    clearFieldErrors(field);
  };

  const handleFieldBlur = (field: CustomerFormField, value: CustomerFormValues[CustomerFormField], onBlur: () => void) => {
    onBlur();
    validateField(field, value);
  };

  const formKey = isEditing ? `customer-edit-${customerToEdit?.id ?? "ready"}` : "customer-new";

  return {
    form,
    formRef,
    formKey,
    isEditing,
    isPending,
    isSatInfoLoading,
    regimenesFiscales,
    usosCfdi,
    getRegimenRfcState,
    getError,
    formError,
    clearFieldErrors,
    clearRegimenRfcError,
    validateField,
    revalidateCodigoPostal,
    handleReset,
    handleTextChange,
    handleNumberChange,
    handleFieldBlur,
    handleFormSubmit,
  };
}
