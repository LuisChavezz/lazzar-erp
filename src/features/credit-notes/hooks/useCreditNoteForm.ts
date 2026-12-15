"use client";

import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import type { FormFieldError } from "@/src/utils/getFieldError";
import type { InvoiceDetail } from "@/src/features/invoicing/interfaces/invoice.interface";
import {
  NotaCreditoFormSchema,
  createNotaCreditoForm,
  type NotaCreditoFacturaSeed,
  type NotaCreditoFormValues,
  type NotaCreditoLineFormValues,
} from "../schemas/credit-note.schema";
import { buildNotaCreditoPayload } from "../utils/buildNotaCreditoPayload";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import { CreditNoteCreateRejectedError } from "../utils/creditNoteErrors";
import {
  getCreateFailureOutcome,
  parseNotaCreditoError,
  useCreateNotaCredito,
  type CreateFailureOutcome,
  type NotaCreditoPendingCreate,
  type NotaCreditoSentMeta,
  type ParsedNotaCreditoError,
} from "./useCreateNotaCredito";

const LINE_ERROR_PREFIX = "nota_credito_detalles";

/**
 * Detecta la ruta de un CAMPO de una línea (`nota_credito_detalles.<i>.<campo>`)
 * y captura su índice (grupo 1) y el nombre del campo (grupo 2), para derivar la
 * clave del error a nivel de línea (`nota_credito_detalles.<i>._form`) de esa
 * misma línea. Mismo mecanismo que `usePaymentForm`/`useStockTransferForm`.
 */
const LINE_FIELD_PATH_RE = new RegExp(`^${LINE_ERROR_PREFIX}\\.(\\d+)\\.(.+)$`);

/**
 * Siembra una línea a partir del concepto de la factura elegido en el selector.
 *
 * Los importes arrancan con los de la factura: acreditar el concepto COMPLETO es
 * el caso normal, y dejarlos vacíos obligaría a teclear números que ya están a
 * la vista. Todos son editables, porque acreditar parcialmente un concepto es
 * igual de legítimo.
 *
 * `cantidad_facturada`/`total_facturado` conservan los valores ORIGINALES aunque
 * el usuario edite los de la nota, para que el renglón siga mostrando contra qué
 * se está acreditando.
 */
const lineFromInvoiceDetail = (
  detalle: InvoiceDetail,
): NotaCreditoLineFormValues => ({
  factura_detalle: detalle.id,
  producto_nombre: detalle.producto_nombre,
  cantidad_facturada: detalle.cantidad,
  total_facturado: detalle.total,
  cantidad: detalle.cantidad,
  precio_unitario: detalle.precio_unitario,
  impuesto: detalle.impuesto,
  subtotal: detalle.subtotal,
  total: detalle.total,
});

/**
 * `submitLockRef` es el candado del CLIC y es del diálogo: se toma de forma
 * SÍNCRONA al enviar (`runWithSubmitLock`), antes de la validación asíncrona
 * de TanStack Form, y se suelta cuando el alta termina, también si la
 * validación falla. Con él se ignoran el segundo clic o Enter, el reinicio del
 * formulario y el cierre del diálogo (Cerrar, X, Esc) a media petición.
 *
 * `pendingCreate` es el candado del DOCUMENTO (EC-1110, `usePendingCreate`):
 * la `Idempotency-Key` y el cuerpo exacto del envío, en la lista. Si el alta
 * pudo registrar la nota sin saberse cómo (`lost`), el envío queda pendiente y
 * el formulario bloqueado hasta «Reintentar envío», que manda los mismos bytes
 * con la misma clave; ningún otro envío sale mientras tanto. Con cualquier otra
 * respuesta definitiva se suelta, y el siguiente envío lleva una clave nueva.
 *
 * `cuenta` es la cuenta por cobrar elegida en el Paso 1 del asistente: siembra
 * la factura, el cliente, la moneda y el saldo. El formulario se monta al entrar
 * al Paso 2 y se desmonta al regresar, así que lo capturado se descarta al
 * cambiar de factura (como en el alta de factura).
 */
export function useCreditNoteForm({
  cuenta,
  onSuccess,
  submitLockRef,
  pendingCreate,
}: {
  cuenta: NotaCreditoFacturaSeed;
  onSuccess?: () => void;
  submitLockRef: RefObject<boolean>;
  /**
   * El alta pendiente de la LISTA (`useNotaCreditoPendingCreate`): vive fuera
   * del diálogo, así que ni regresar al Paso 1 ni cerrar y volver a abrir la
   * borran.
   */
  pendingCreate: NotaCreditoPendingCreate;
}) {
  // ── Estado de UI ─────────────────────────────────────────────────────────
  // Errores indexados por ruta ("total", "nota_credito_detalles.0.cantidad").
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverBanner, setServerBanner] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Claves estables por línea, para que borrar una línea intermedia no reutilice
  // el estado local de otra. Arranca vacío: las líneas las siembra el selector.
  const lineKeyCounter = useRef(0);
  const [lineKeys, setLineKeys] = useState<number[]>([]);

  // ── Helpers de errores ───────────────────────────────────────────────────
  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  const clearError = (path: string) => {
    setErrors((prev) => {
      // Al limpiar el error de un CAMPO de una línea se limpia también el de
      // LÍNEA (`_form`): si el usuario edita la línea la está corrigiendo, así
      // que el aviso del backend deja de ser vigente.
      const match = LINE_FIELD_PATH_RE.exec(path);
      const lineFormKey =
        match && match[2] !== "_form"
          ? `${LINE_ERROR_PREFIX}.${match[1]}._form`
          : null;
      const keys = [path, lineFormKey].filter(
        (key): key is string => key !== null,
      );
      if (!keys.some((key) => key in prev)) {
        return prev;
      }
      const next = { ...prev };
      keys.forEach((key) => delete next[key]);
      return next;
    });
  };

  /** Descarta TODOS los errores de línea (y el banner). Se usa al quitar o
   *  reemplazar líneas, porque ambas operaciones recorren los índices. */
  const resetLineErrors = () => {
    setErrors((prev) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(prev)) {
        if (!key.startsWith(LINE_ERROR_PREFIX)) next[key] = value;
      }
      return next;
    });
    setServerBanner(null);
  };

  // ── Reparto del error del backend ────────────────────────────────────────
  /** Errores de campo y de línea del backend, en sus rutas. */
  const applyFieldErrors = (parsed: ParsedNotaCreditoError) => {
    const next: Record<string, string> = {};

    (Object.keys(parsed.fieldErrors) as (keyof typeof parsed.fieldErrors)[]).forEach(
      (field) => {
        const message = parsed.fieldErrors[field];
        if (message) next[field] = message;
      },
    );

    Object.entries(parsed.lineErrors).forEach(([index, fields]) => {
      Object.entries(fields).forEach(([field, message]) => {
        next[`${LINE_ERROR_PREFIX}.${index}.${field}`] = message;
      });
    });

    setErrors((prev) => ({ ...prev, ...next }));
    return Object.keys(next).length > 0;
  };

  /**
   * Error de validación (`total`, `factura`, campos) y guardado atómico: se le
   * dice al usuario explícitamente que NADA quedó registrado, para que no
   * busque una nota a medias ni reintente creyendo que duplicará algo. Cuando la
   * nota iba a emitirse, eso incluye el saldo de la cuenta por cobrar, que
   * tampoco se movió.
   */
  const showNothingRegistered = (parsed: ParsedNotaCreditoError) => {
    const hasFieldOrLine = applyFieldErrors(parsed);
    const detail =
      parsed.formError ??
      (hasFieldOrLine ? "Revisa los campos marcados." : "Intenta de nuevo.");
    setServerBanner(`No se registró ninguna nota de crédito. ${detail}`);
  };

  /** Lo que el formulario hace con el desenlace del PRIMER envío. */
  const handleServerError = (
    parsed: ParsedNotaCreditoError,
    outcome: CreateFailureOutcome | null,
  ) => {
    // La nota pudo quedar guardada sin saberse cómo: el envío queda pendiente
    // (`markLost`) y el formulario bloqueado hasta «Reintentar envío», que lo
    // resuelve con la misma clave. Sin respuesta, el aviso del envío pendiente
    // lo explica solo (`message: null`).
    if (outcome?.kind === "lost") {
      applyFieldErrors(parsed);
      setServerBanner(outcome.message);
      pendingCreate.markLost();
      return;
    }
    // Cualquier otro desenlace es definitivo: el siguiente envío lleva una
    // clave nueva.
    pendingCreate.clear();
    // Facturama rechazó y la nota quedó `Cancelada` con el saldo restituido: se
    // conserva lo capturado para corregirlo y volver a emitir (nota nueva).
    if (outcome?.kind === "cancelled") {
      applyFieldErrors(parsed);
      setServerBanner(outcome.message);
      return;
    }
    // La nota quedó emitida —con el timbrado pendiente, o timbrada y con un
    // error posterior (la póliza, #749)—: el alta sí ocurrió y reenviar
    // rebajaría el saldo otra vez, así que el formulario se cierra como en un
    // éxito; el toast de la mutación dice el estado real de la nota y el listado
    // ya se refresca en su `onSettled`.
    if (outcome?.kind === "pending" || outcome?.kind === "emitted") {
      onSuccess?.();
      return;
    }
    showNothingRegistered(parsed);
  };

  /**
   * Un rechazo definitivo de «Reintentar envío» con el formulario montado (el
   * envío ya se soltó): la nota rechazada (`Cancelada`) con su aviso, o el error
   * de validación repartido en los campos.
   */
  const handleRetryFailure = (error: unknown, meta: NotaCreditoSentMeta) => {
    if (error instanceof CreditNoteCreateRejectedError) {
      setServerBanner(error.message);
      return;
    }
    const parsed = parseNotaCreditoError(error);
    const outcome = getCreateFailureOutcome(parsed, meta);
    if (outcome?.kind === "cancelled") {
      applyFieldErrors(parsed);
      setServerBanner(outcome.message);
      return;
    }
    showNothingRegistered(parsed);
  };

  const { mutateAsync: createNotaMutation, isPending: isCreating } =
    useCreateNotaCredito(handleServerError);

  // ── Formulario ───────────────────────────────────────────────────────────
  // Solo al montar: la factura no cambia dentro del Paso 2 (se cambia en el 1).
  const [defaultValues] = useState<NotaCreditoFormValues>(() => createNotaCreditoForm(cuenta));

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      // El `fieldset` bloqueado ya deshabilita los botones; esto cubre cualquier
      // otro disparo del envío.
      if (pendingCreate.isBlocked) return;
      setServerBanner(null);

      const parsed = NotaCreditoFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          if (!nextErrors[key]) nextErrors[key] = issue.message;
        });
        setErrors(nextErrors);
        return;
      }
      setErrors({});

      // El reenvío concurrente lo impide el candado del envío (`submitLockRef`),
      // tomado antes de validar. La clave y el cuerpo se fijan AQUÍ, una sola
      // vez: «Reintentar envío» manda exactamente los mismos bytes. Con un
      // envío pendiente no sale otro (`begin` devuelve `null`).
      const payload = buildNotaCreditoPayload(parsed.data);
      const meta: NotaCreditoSentMeta = { estatus: payload.estatus, folio: payload.folio };
      const submission = pendingCreate.begin(payload, meta);
      if (!submission) return;
      setIsSubmitting(true);

      try {
        await createNotaMutation({ submission, meta });
        pendingCreate.clear();
        // Valores frescos en cada limpieza: reusar un objeto memoizado haría que
        // una sola instancia de `nota_credito_detalles` respaldara el montaje
        // inicial y todos los `reset`, y bastaría una escritura en sitio del
        // arreglo para que la siguiente alta arrancara con las líneas de la nota
        // anterior.
        form.reset(createNotaCreditoForm(cuenta));
        setLineKeys([]);
        setErrors({});
        setServerBanner(null);
        onSuccess?.();
      } catch {
        // El error ya se repartió en `handleServerError` (banner + errores por
        // campo/línea, y `markLost` o `clear` del envío) y el toast salió desde
        // la mutación. Se captura aquí a propósito: sin este `catch`, el rechazo
        // de `mutateAsync` escaparía por el `void form.handleSubmit()` como
        // unhandled rejection.
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  const isPending = isSubmitting || isCreating;

  // ── Líneas ───────────────────────────────────────────────────────────────
  /** Agrega de golpe los conceptos de factura que el selector devolvió. */
  const addLines = (detalles: InvoiceDetail[]) => {
    if (detalles.length === 0) return;
    const newKeys: number[] = [];
    detalles.forEach((detalle) => {
      form.pushFieldValue(
        "nota_credito_detalles",
        lineFromInvoiceDetail(detalle),
      );
      newKeys.push(lineKeyCounter.current++);
    });
    setLineKeys((prev) => [...prev, ...newKeys]);
    // Agregar al FINAL no recorre los índices existentes, así que sus errores
    // siguen siendo válidos y se conservan a propósito. Solo se limpia el error
    // del arreglo (conceptos repetidos), que acaba de recalcularse.
    clearError("nota_credito_detalles");
  };

  const removeLine = (index: number) => {
    form.removeFieldValue("nota_credito_detalles", index);
    setLineKeys((prev) => prev.filter((_, i) => i !== index));
    resetLineErrors();
  };

  // ── Submit / reset ───────────────────────────────────────────────────────
  /**
   * Envía el formulario fijando primero el `estatus` con el que se va a crear.
   *
   * El estatus vive en los VALORES del formulario (no como argumento del envío)
   * porque el `superRefine` del esquema aplica reglas distintas según cuál sea:
   * a un borrador no se le exige todavía un total mayor a 0 ni caber en el saldo
   * de la cuenta por cobrar. `setFieldValue` escribe en el store de forma
   * síncrona, así que el `handleSubmit` de la línea siguiente ya lee el valor
   * nuevo.
   */
  const submitAs = (estatus: NotaCreditoFormValues["estatus"]) => {
    // Con un envío en curso no se toca ni el estatus: la etiqueta de pendiente
    // sigue en el botón que se pulsó. Con uno pendiente, no sale otro.
    if (submitLockRef.current || pendingCreate.isBlocked) return;
    form.setFieldValue("estatus", estatus);
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit());
  };

  /**
   * Valida lo capturado como si se enviara con `estatus`, sin enviarlo: antes
   * de pedir la confirmación de "Emitir nota", para no confirmar una nota que el
   * esquema va a rechazar. Pinta los errores, como el envío.
   */
  const validateAs = (estatus: NotaCreditoFormValues["estatus"]): boolean => {
    if (submitLockRef.current || pendingCreate.isBlocked) return false;
    form.setFieldValue("estatus", estatus);
    setServerBanner(null);
    const parsed = NotaCreditoFormSchema.safeParse(form.state.values);
    if (parsed.success) return true;
    const nextErrors: Record<string, string> = {};
    parsed.error.issues.forEach((issue) => {
      const key = issue.path.join(".");
      if (!nextErrors[key]) nextErrors[key] = issue.message;
    });
    setErrors(nextErrors);
    return false;
  };

  /**
   * `onSubmit` nativo del `<form>`: se dispara al pulsar Enter dentro de un
   * campo. Guarda como BORRADOR, la opción inocua — emitir mueve el saldo de una
   * cuenta por cobrar y no debe poder ocurrir por un Enter accidental; para eso
   * está su botón explícito.
   */
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    submitAs("Borrador");
  };

  const handleReset = () => {
    if (submitLockRef.current || pendingCreate.isBlocked) return;
    form.reset(createNotaCreditoForm(cuenta));
    setLineKeys([]);
    setErrors({});
    setServerBanner(null);
  };

  return {
    form,
    isPending,
    isBlocked: pendingCreate.isBlocked,
    lineKeys,
    serverBanner,
    dismissBanner: () => setServerBanner(null),
    getError,
    clearError,
    addLines,
    removeLine,
    submitAs,
    validateAs,
    /**
     * «Reintentar envío» desde este paso: un rechazo definitivo del reenvío se
     * reparte en el formulario (`handleRetryFailure`).
     */
    retryPendingCreate: () => void pendingCreate.retry({ onFailed: handleRetryFailure }),
    handleFormSubmit,
    handleReset,
  };
}
