"use client";

import { useMemo } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { useCustomers } from "@/src/features/customers/hooks/useCustomers";
import { useCurrencies } from "@/src/features/currency/hooks/useCurrencies";
import { findLocalCurrencyId } from "@/src/features/currency/utils/currencyLookup";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";
import {
  RegisterPendingInvoiceSchema,
  type RegisterPendingInvoiceFormValues,
} from "../schemas/register-pending-invoice.schema";
import type { RegisterPendingInvoiceBody } from "../interfaces/register-pending-invoice.interface";
import {
  useRegisterPendingInvoice,
  type RegisterPendingInvoiceField,
} from "./useRegisterPendingInvoice";

type SelectOption = { value: number; label: string };

const DEFAULT_VALUES: RegisterPendingInvoiceFormValues = {
  cliente: 0,
  moneda: 0,
  pedido: 0,
  folio: "",
  fecha_vencimiento: "",
  subtotal: "",
  descuento: "0.00",
  impuestos: "0.00",
  total: "",
  tipo_cambio: "",
  referencia: "",
  observaciones: "",
};

/**
 * useRegisterPendingInvoiceForm
 *
 * Lógica de TanStack Form para registrar una factura pendiente por cobrar.
 * Errores por campo con `useFormFieldErrors`: los de cliente salen de la
 * validación Zod (`safeParse` en el submit) y los de servidor los pinta la
 * mutación con `setServerFieldError` a partir de las llaves del `400`; al
 * mostrarlos gana el de servidor.
 *
 * `submitLockRef` es el ÚNICO candado del envío y es del diálogo: se toma de
 * forma SÍNCRONA al empezar `handleFormSubmit` (antes de la validación
 * asíncrona de TanStack Form, que retrasa la mutación) y se suelta cuando el
 * envío termina, también si la validación falla. Con él se ignoran el segundo
 * clic o Enter y el cierre del diálogo (Cerrar, X, Esc).
 */
export function useRegisterPendingInvoiceForm({
  onSuccess,
  submitLockRef,
}: { onSuccess?: () => void; submitLockRef: RefObject<boolean> }) {
  // ─── Catálogos (reutilizados tal cual de sus módulos) ────────────────────
  const {
    customers,
    isLoading: isLoadingCustomers,
    isInitialError: isErrorCustomers,
  } = useCustomers();
  const {
    data: currencies = [],
    isLoading: isLoadingCurrencies,
    isInitialError: isErrorCurrencies,
  } = useCurrencies();
  // Los pedidos ya no son un catálogo: se buscan en el servidor por cliente y
  // moneda (`CxcPedidoPicker`), así que no bloquean el formulario.
  const isLoadingCatalogs = isLoadingCustomers || isLoadingCurrencies;
  // Si cualquier catálogo falla, el formulario no puede armarse con selects
  // válidos: se expone para que el diálogo muestre un estado de error en vez de
  // renderizar el formulario con dropdowns vacíos (que se confundirían con
  // catálogos legítimamente vacíos). Los dos exponen `isInitialError`: un
  // refetch fallido con datos cargados conserva el formulario y avisa por toast.
  const isErrorCatalogs = isErrorCustomers || isErrorCurrencies;

  // ─── Opciones derivadas ──────────────────────────────────────────────────
  const customerOptions = useMemo<SelectOption[]>(
    () =>
      customers
        .filter((c) => c.activo)
        .map((c) => ({
          value: Number(c.id),
          label: c.razon_social?.trim() || c.nombre,
        })),
    [customers],
  );

  const currencyOptions = useMemo<SelectOption[]>(
    () =>
      currencies
        .filter((c) => c.activo)
        .map((c) => ({ value: c.id, label: `${c.codigo_iso} — ${c.nombre}` })),
    [currencies],
  );

  /**
   * `codigo_iso` de la moneda elegida (`null` sin moneda o si ya no está entre
   * las activas, las mismas que ofrece `currencyOptions`): decide si se pide el
   * tipo de cambio y rotula los importes. Elegida pero `null` es un error de
   * `moneda` en el schema.
   */
  const getCurrencyCode = (moneda: number): string | null =>
    moneda > 0
      ? (currencies.find((c) => c.id === moneda && c.activo)?.codigo_iso ?? null)
      : null;

  // ─── Estado de errores ───────────────────────────────────────────────────
  const {
    getError,
    setServerFieldError,
    clearFieldErrors,
    replaceClientErrors,
    clearServerErrors,
    clearAllErrors,
  } = useFormFieldErrors<RegisterPendingInvoiceField>();

  const { mutateAsync: registerInvoice, isPending: isRegistering } =
    useRegisterPendingInvoice(setServerFieldError);

  // ─── Validación ──────────────────────────────────────────────────────────
  const validateForm = (values: RegisterPendingInvoiceFormValues) => {
    const parsed = RegisterPendingInvoiceSchema.safeParse({
      ...values,
      moneda_codigo: getCurrencyCode(values.moneda),
    });
    if (parsed.success) {
      replaceClientErrors({});
      return parsed.data;
    }

    const nextErrors: Partial<Record<RegisterPendingInvoiceField, string>> = {};
    parsed.error.issues.forEach((issue) => {
      const field = issue.path[0] as RegisterPendingInvoiceField;
      if (!field || nextErrors[field]) return;
      nextErrors[field] = issue.message;
    });
    replaceClientErrors(nextErrors);
    return null;
  };

  // ─── Moneda preseleccionada (EC-1069) ────────────────────────────────────
  // MXN, si el catálogo trae una sola activa. Editable; "Limpiar" y la
  // captura siguiente vuelven a arrancar con ella.
  const localCurrencyId = findLocalCurrencyId(currencies);
  const resetValues = (): RegisterPendingInvoiceFormValues => ({
    ...DEFAULT_VALUES,
    moneda: localCurrencyId ?? 0,
  });

  // ─── Formulario ──────────────────────────────────────────────────────────
  const form = useForm({
    defaultValues: DEFAULT_VALUES,
    onSubmit: async ({ value }) => {
      // Los errores del `400` anterior ya no aplican a este envío.
      clearServerErrors();
      // `parsed` trae los montos normalizados (p. ej. descuento "" → "0.00").
      const parsed = validateForm(value);
      if (!parsed) return;

      try {
        const folio = parsed.folio.trim();
        const fechaVencimiento = parsed.fecha_vencimiento.trim();
        const referencia = parsed.referencia.trim();
        const observaciones = parsed.observaciones.trim();

        const body: RegisterPendingInvoiceBody = {
          cliente: parsed.cliente,
          moneda: parsed.moneda,
          pedido: parsed.pedido > 0 ? parsed.pedido : null,
          subtotal: parsed.subtotal,
          descuento: parsed.descuento,
          impuestos: parsed.impuestos,
          total: parsed.total,
          // Solo fuera de MXN: en MXN el backend lo validaría aunque lo descarte.
          ...(parsed.tipo_cambio !== null ? { tipo_cambio: parsed.tipo_cambio } : {}),
          // Solo se incluyen cuando tienen valor: `folio` vacío deja que el
          // backend lo autogenere; los demás son opcionales.
          ...(folio ? { folio } : {}),
          ...(fechaVencimiento ? { fecha_vencimiento: fechaVencimiento } : {}),
          ...(referencia ? { referencia } : {}),
          ...(observaciones ? { observaciones } : {}),
        };

        await registerInvoice(body);

        form.reset(resetValues());
        clearAllErrors();
        onSuccess?.();
      } catch {
        // Los errores de campo/toast ya se manejaron en `onError` de la mutación.
      }
    },
  });

  const isPending = isRegistering;

  // El catálogo de monedas puede llegar después de montar: la moneda se coloca
  // con el campo vacío, una vez, sin pisar una elección del usuario. Se fija
  // directo (no por el select), así que no limpia cliente ni pedido.
  useLateFieldDefault({
    defaultValue: localCurrencyId,
    empty: 0,
    read: () => form.getFieldValue("moneda"),
    write: (id) => form.setFieldValue("moneda", id, { dontUpdateMeta: true }),
  });

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit());
  };

  const handleReset = () => {
    if (submitLockRef.current) return;
    form.reset(resetValues());
    clearAllErrors();
  };

  return {
    form,
    isPending,
    isLoadingCatalogs,
    isErrorCatalogs,
    customerOptions,
    currencyOptions,
    getCurrencyCode,
    getError,
    clearFieldErrors,
    handleFormSubmit,
    handleReset,
  };
}
