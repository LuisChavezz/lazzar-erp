"use client";

import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import {
  CuentaPorPagarFormSchema,
  createCuentaPorPagarForm,
} from "../schemas/accounts-payable.schema";
import { buildCuentaPorPagarPayload } from "../utils/buildCuentaPorPagarPayload";
import {
  CXP_CONFLICT_FALLBACK_MESSAGE,
  CXP_CREATE_UNCONFIRMED_MESSAGE,
  type ParsedCuentaPorPagarError,
} from "../utils/parseCuentaPorPagarError";
import { useCreateCuentaPorPagar } from "./useCreateCuentaPorPagar";
import type { FacturaProveedorBase } from "../interfaces/factura-proveedor.interface";

/**
 * Aviso del backend para el banner del formulario. `canRetry` distingue un 409
 * —otra operación tenía la factura bloqueada: la MISMA petición puede funcionar
 * al reintentarla— de un rechazo que exige corregir algo antes de reenviar.
 */
export interface AccountPayableServerError {
  message: string;
  canRetry: boolean;
}

/**
 * Paso 2 ("Datos") del alta manual de una cuenta por pagar.
 *
 * `factura` es la elegida en el Paso 1: siembra `proveedor`, `total` y el
 * vencimiento con `createCuentaPorPagarForm` (la definición única de la
 * derivación factura → CxP), así que lo que viaja no puede discrepar del cruce
 * del backend. El formulario se monta al entrar al Paso 2 y se desmonta al
 * regresar: cambiar de factura descarta lo capturado.
 *
 * `submitLockRef` es el candado del envío y es del asistente: se toma de forma
 * SÍNCRONA al enviar (`runWithSubmitLock`), antes de la validación, y se suelta
 * al terminar. Con él se ignoran el segundo clic o Enter, "Limpiar" y el cierre
 * del diálogo a media petición.
 */
export function useAccountPayableForm({
  factura,
  onSuccess,
  submitLockRef,
}: {
  factura: FacturaProveedorBase;
  onSuccess?: () => void;
  submitLockRef: RefObject<boolean>;
}) {
  // ── Estado de UI ─────────────────────────────────────────────────────────
  // Ref al `<form>` para llevar la vista al primer campo inválido tras una
  // validación local fallida (mismo cableado que `usePolizaForm`).
  const formRef = useRef<HTMLFormElement | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<AccountPayableServerError | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  const clearErrors = (...paths: string[]) => {
    setErrors((prev) => {
      if (!paths.some((path) => path in prev)) return prev;
      const next = { ...prev };
      paths.forEach((path) => delete next[path]);
      return next;
    });
  };

  // ── Reparto del error del backend ────────────────────────────────────────
  const handleServerError = (parsed: ParsedCuentaPorPagarError) => {
    // Sin confirmar el resultado, el banner no puede decir que no se registró
    // nada: manda a revisar el listado (ver `CXP_CREATE_UNCONFIRMED_MESSAGE`).
    if (parsed.unconfirmed) {
      setServerError({
        message: parsed.formError ?? CXP_CREATE_UNCONFIRMED_MESSAGE,
        canRetry: false,
      });
      return;
    }

    const next: Record<string, string> = {};
    Object.entries(parsed.fieldErrors).forEach(([field, message]) => {
      if (message) next[field] = message;
    });
    setErrors((prev) => ({ ...prev, ...next }));

    // El alta es atómica: se dice explícitamente que NADA quedó registrado, para
    // que nadie busque una cuenta a medias antes de reintentar.
    if (parsed.kind === "conflict") {
      setServerError({
        message: `No se registró la cuenta por pagar. ${
          parsed.formError ?? CXP_CONFLICT_FALLBACK_MESSAGE
        }`,
        canRetry: true,
      });
      return;
    }

    const hasFieldErrors = Object.keys(next).length > 0;
    const detail =
      parsed.formError ??
      (hasFieldErrors ? "Revisa los campos marcados." : "Intenta de nuevo.");
    setServerError({
      message: `No se registró la cuenta por pagar. ${detail}`,
      canRetry: false,
    });
  };

  const { mutateAsync: createCuentaMutation, isPending: isCreating } =
    useCreateCuentaPorPagar(handleServerError);

  // ── Formulario ───────────────────────────────────────────────────────────
  // Solo al montar: la factura no cambia dentro del Paso 2 (se cambia en el 1).
  const [defaultValues] = useState(() => createCuentaPorPagarForm(factura));

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setServerError(null);

      const parsed = CuentaPorPagarFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          if (!nextErrors[key]) nextErrors[key] = issue.message;
        });
        setErrors(nextErrors);
        // Los campos son todos de primer nivel, así que la ruta del issue ya es
        // el `name` del control.
        scrollToFirstValidationError(formRef.current, Object.keys(nextErrors));
        return;
      }
      setErrors({});

      // El reenvío concurrente lo impide el candado del envío (`submitLockRef`).
      setIsSubmitting(true);

      try {
        await createCuentaMutation(buildCuentaPorPagarPayload(parsed.data));
        setErrors({});
        setServerError(null);
        onSuccess?.();
      } catch {
        // El error ya se repartió en `handleServerError` (banner + errores por
        // campo) y el toast salió desde la mutación. Se captura aquí a propósito:
        // sin este `catch`, el rechazo de `mutateAsync` escaparía por el
        // `void form.handleSubmit()` como unhandled rejection.
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  const isPending = isSubmitting || isCreating;

  const submit = () => {
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit());
  };

  /** Reintento tras un 409: reenvía exactamente los mismos valores. */
  const retrySubmit = submit;

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    submit();
  };

  /** "Limpiar": regresa el vencimiento y las observaciones a lo de la factura. */
  const handleReset = () => {
    if (submitLockRef.current) return;
    form.reset(createCuentaPorPagarForm(factura));
    setErrors({});
    setServerError(null);
  };

  return {
    form,
    formRef,
    isPending,
    serverError,
    dismissServerError: () => setServerError(null),
    retrySubmit,
    getError,
    clearErrors,
    handleFormSubmit,
    handleReset,
  };
}
