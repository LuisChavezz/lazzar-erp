"use client";

import { useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";
import { useForm } from "@tanstack/react-form";
import toast from "react-hot-toast";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import { fieldNameFromIssuePath } from "@/src/utils/fieldNameFromIssuePath";
import type {
  PurchaseOrder,
  PurchaseOrderReceipt,
} from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import { runWithSubmitLock } from "@/src/utils/actionLocks";
import {
  SupplierInvoiceFormSchema,
  TOAST_ID_BLOQUEO_REGISTRO_ALTA,
  calcularTotales,
  centavosAMoneda,
  motivoBloqueoRegistro,
  type SupplierInvoiceFormValues,
} from "../schemas/supplier-invoice.schema";
import type { FacturaProveedor } from "../interfaces/supplier-invoice.interface";
import { buildSupplierInvoicePayload } from "../utils/buildSupplierInvoicePayload";
import { supplierInvoiceFormFromDocumento } from "../utils/supplierInvoiceDocument";
import type { ParsedSupplierInvoiceError } from "../utils/parseSupplierInvoiceError";
import {
  lineFromReceptionOption,
  type ReceptionLineOption,
} from "../utils/receptionLineOptions";
import {
  parseSupplierInvoiceCreateError,
  useCreateSupplierInvoice,
  type SupplierInvoicePendingCreate,
  type SupplierInvoiceRetryTarget,
} from "./useCreateSupplierInvoice";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";

const LINE_ERROR_PREFIX = "factura_proveedor_detalles";

/**
 * Ruta de un CAMPO de un renglón (`factura_proveedor_detalles.<i>.<campo>`):
 * captura índice y campo para limpiar también el `_form` de ese renglón. Mismo
 * mecanismo que `usePolizaForm`.
 */
const LINE_FIELD_PATH_RE = new RegExp(`^${LINE_ERROR_PREFIX}\\.(\\d+)\\.(.+)$`);

/**
 * Paso 2 ("Partidas") del alta: `oc` y `recepcion` llegan elegidas del Paso 1 y
 * siembran proveedor, moneda, sucursal y tasa (`supplierInvoiceFormFromDocumento`).
 * El formulario se monta al entrar al Paso 2 y se desmonta al regresar, así que
 * lo capturado se descarta al cambiar de documento.
 *
 * `submitLockRef` es el candado del envío, del asistente: se toma de forma
 * SÍNCRONA al enviar (`runWithSubmitLock`), antes de la validación, y se suelta
 * al terminar. Con él se ignoran el segundo clic o Enter, el reinicio y el
 * cierre del diálogo a media petición.
 */
export function useSupplierInvoiceForm({
  oc,
  recepcion,
  onSuccess,
  submitLockRef,
  pendingCreate,
}: {
  oc: PurchaseOrder;
  recepcion: PurchaseOrderReceipt;
  onSuccess?: (factura: FacturaProveedor) => void;
  submitLockRef: RefObject<boolean>;
  /**
   * El alta pendiente (`useSupplierInvoicePendingCreate`), de la lista: con una
   * respuesta perdida no se registra otra factura hasta "Reintentar envío".
   */
  pendingCreate: SupplierInvoicePendingCreate;
}) {
  // ── Estado de UI ─────────────────────────────────────────────────────────
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverBanner, setServerBanner] = useState<string | null>(null);
  // Cambia en CADA rechazo, para que la vista se desplace al banner aunque el
  // texto sea idéntico al anterior. Mismo recurso que `usePolizaForm`.
  const [bannerErrorTick, setBannerErrorTick] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  // Claves estables por renglón. Arranca vacío: los siembra el selector.
  const lineKeyCounter = useRef(0);
  const [lineKeys, setLineKeys] = useState<number[]>([]);

  // ── Helpers de errores ───────────────────────────────────────────────────
  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  const clearError = (path: string) => {
    setErrors((prev) => {
      const match = LINE_FIELD_PATH_RE.exec(path);
      const lineFormKey =
        match && match[2] !== "_form" ? `${LINE_ERROR_PREFIX}.${match[1]}._form` : null;
      const keys = [path, lineFormKey].filter((key): key is string => key !== null);
      if (!keys.some((key) => key in prev)) return prev;
      const next = { ...prev };
      keys.forEach((key) => delete next[key]);
      return next;
    });
  };

  /** Descarta los errores de renglón (y el banner): quitar o reemplazar renglones recorre los índices. */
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
  const handleServerError = (parsed: ParsedSupplierInvoiceError) => {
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

    const hasFieldOrLine =
      Object.keys(parsed.fieldErrors).length > 0 ||
      Object.keys(parsed.lineErrors).length > 0;
    const detail =
      parsed.formError ??
      (hasFieldOrLine ? "Revisa los campos marcados." : "Intenta de nuevo.");
    // Sin respuesta legible no se sabe si se guardó: lo dice el aviso del envío
    // pendiente (`PendingCreateNotice`, con "Reintentar envío"), no un banner
    // (EC-1098). Con respuesta, el alta es atómica: NADA quedó guardado —ni la
    // factura, ni sus partidas, ni una cuenta por pagar si se iba a registrar—.
    if (parsed.unconfirmed) return;
    setServerBanner(`No se guardó la factura. ${detail}`);
    setBannerErrorTick((tick) => tick + 1);
  };

  const { mutateAsync: createMutation, isPending: isCreating } =
    useCreateSupplierInvoice(handleServerError);

  // ── Formulario ───────────────────────────────────────────────────────────
  // Estable porque `useForm` recibe `defaultValues` en cada `update` (mismo
  // motivo que en `usePolizaForm`); solo al montar: el documento se cambia en el
  // Paso 1.
  const [defaultValues] = useState<SupplierInvoiceFormValues>(() =>
    supplierInvoiceFormFromDocumento(oc, recepcion),
  );

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setServerBanner(null);

      const parsed = SupplierInvoiceFormSchema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          if (!nextErrors[key]) nextErrors[key] = issue.message;
        });
        setErrors(nextErrors);
        scrollToFirstValidationError(
          formRef.current,
          parsed.error.issues.map((issue) => fieldNameFromIssuePath(issue.path)),
        );
        return;
      }

      // ── Guarda de REGISTRO: la misma que la fila y la edición ─────────────
      // Solo con la intención "Registrada" y con el formulario ya válido (con
      // renglones inválidos las sumas no significan nada y su campo ya avisa). El
      // total es el DERIVADO que viajará en el POST, así que la guarda juzga
      // exactamente lo que copiaría la CxP.
      if (parsed.data.estatus_objetivo === "Registrada") {
        const { totalCents } = calcularTotales(
          parsed.data.factura_proveedor_detalles,
          parsed.data.tasa_iva,
        );
        const bloqueo = motivoBloqueoRegistro({
          folio: parsed.data.folio,
          fecha_vencimiento: parsed.data.fecha_vencimiento,
          observaciones: parsed.data.observaciones,
          total: centavosAMoneda(totalCents),
          factura_proveedor_detalles: parsed.data.factura_proveedor_detalles,
        });
        if (bloqueo) {
          // `causa` y no `motivo`: aquí las partidas todavía se corrigen.
          toast.error(
            `${bloqueo.causa} Revisa las cantidades, los precios y los descuentos de las partidas.`,
            { id: TOAST_ID_BLOQUEO_REGISTRO_ALTA, duration: 9000 },
          );
          return;
        }
      }
      // Ya no hay bloqueo (o se guarda como borrador): un aviso de un intento
      // anterior contradiría al envío en curso.
      toast.dismiss(TOAST_ID_BLOQUEO_REGISTRO_ALTA);

      // La clave y el cuerpo se fijan AQUÍ, una sola vez: un reintento manda
      // exactamente los mismos bytes. Con un envío pendiente no hay otro.
      const submission = pendingCreate.begin(buildSupplierInvoicePayload(parsed.data), {
        recepcion: recepcion.id,
      });
      if (!submission) return;

      setErrors({});
      setIsSubmitting(true);

      try {
        const factura = await createMutation(submission);
        pendingCreate.clear();
        // Valores frescos en cada limpieza (ver `usePolizaForm`).
        form.reset(supplierInvoiceFormFromDocumento(oc, recepcion));
        setLineKeys([]);
        setErrors({});
        setServerBanner(null);
        // La factura CREADA (respuesta del POST): quien monta el formulario puede
        // necesitar sus datos, p. ej. el listado para mostrar su proveedor.
        onSuccess?.(factura);
      } catch (error) {
        // El error ya se repartió en `handleServerError` y el toast salió de la
        // mutación. Se captura para que el rechazo de `mutateAsync` no escape por
        // `void form.handleSubmit()` como unhandled rejection. Sin respuesta, la
        // factura pudo registrarse: el envío queda pendiente. Cualquier otro
        // error no consumió la clave y el siguiente envío lleva una nueva.
        if (isCreateOutcomeUnknown(error)) pendingCreate.markLost();
        else pendingCreate.clear();
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  const isPending = isSubmitting || isCreating || pendingCreate.isRetrying;

  // ── Renglones ────────────────────────────────────────────────────────────
  /** Agrega de golpe las partidas que devolvió el selector. */
  const addLines = (options: ReceptionLineOption[]) => {
    if (options.length === 0) return;
    const newKeys: number[] = [];
    options.forEach((option) => {
      form.pushFieldValue("factura_proveedor_detalles", lineFromReceptionOption(option));
      newKeys.push(lineKeyCounter.current++);
    });
    setLineKeys((prev) => [...prev, ...newKeys]);
    clearError("factura_proveedor_detalles");
  };

  const removeLine = (index: number) => {
    form.removeFieldValue("factura_proveedor_detalles", index);
    setLineKeys((prev) => prev.filter((_, i) => i !== index));
    resetLineErrors();
  };

  // ── Submit / reset ───────────────────────────────────────────────────────
  /**
   * Envía fijando primero la INTENCIÓN. Vive en los valores del formulario
   * porque el `superRefine` exige `fecha_vencimiento` solo al registrar.
   * `setFieldValue` escribe de forma síncrona, así que `handleSubmit` ya lee el
   * valor nuevo. Mismo mecanismo que `submitAs` en pólizas.
   */
  const submitAs = (objetivo: SupplierInvoiceFormValues["estatus_objetivo"]) => {
    // Con un envío en curso no se toca ni la intención: la etiqueta de pendiente
    // sigue en el botón que se pulsó.
    if (submitLockRef.current || pendingCreate.isBlocked) return;
    form.setFieldValue("estatus_objetivo", objetivo);
    void runWithSubmitLock(submitLockRef, () => form.handleSubmit());
  };

  /**
   * Enter dentro de un campo guarda como BORRADOR: registrar genera una cuenta
   * por pagar y congela los importes, y no debe ocurrir por un Enter accidental.
   */
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    submitAs("Borrador");
  };

  const handleReset = () => {
    if (submitLockRef.current) return;
    toast.dismiss(TOAST_ID_BLOQUEO_REGISTRO_ALTA);
    form.reset(supplierInvoiceFormFromDocumento(oc, recepcion));
    setLineKeys([]);
    setErrors({});
    setServerBanner(null);
  };

  return {
    form,
    formRef,
    /**
     * Destino del rechazo de "Reintentar envío" (EC-1098): la recepción de este
     * formulario y el mismo reparto que el alta (campos, renglones y banner).
     */
    retryTarget: {
      recepcion: recepcion.id,
      apply: (error: unknown) => handleServerError(parseSupplierInvoiceCreateError(error)),
    } satisfies SupplierInvoiceRetryTarget,
    isPending,
    lineKeys,
    serverBanner,
    bannerErrorTick,
    dismissBanner: () => setServerBanner(null),
    getError,
    clearError,
    addLines,
    removeLine,
    submitAs,
    handleFormSubmit,
    handleReset,
  };
}
