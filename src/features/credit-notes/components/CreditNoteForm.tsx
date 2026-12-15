"use client";

import { useState } from "react";
import type { RefObject } from "react";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { useStore } from "@tanstack/react-form";
import { useSession } from "next-auth/react";
import { FormInput } from "@/src/components/FormInput";
import { MoneyInput } from "@/src/components/MoneyInput";
import { FormTextarea } from "@/src/components/FormTextarea";
import {
  FormCancelButton,
  FormSecondaryButton,
  FormSubmitButton,
} from "@/src/components/FormButtons";
import { Button } from "@/src/components/Button";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { FormSection } from "@/src/components/FormSection";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import { InfoIcon, PlusIcon, RejectIcon, DeleteIcon } from "@/src/components/Icons";
import { formatMoneyValueOrDash, formatQuantityValue } from "@/src/utils/formatCurrency";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import {
  centavosAMoneda,
  notaCreditoTotal,
  sumTotalesDeLineasEnCentavos,
} from "../schemas/credit-note.schema";
import { useCreditNoteForm } from "../hooks/useCreditNoteForm";
import type { NotaCreditoPendingCreate } from "../hooks/useCreateNotaCredito";
import { financeWriteBlock, getFinanceWriteState } from "@/src/utils/financeWrite";
import { InvoiceLinesSelectorDialog } from "./InvoiceLinesSelectorDialog";
import {
  CREDIT_NOTE_EMIT_PERMISSION_REASON,
  CREDIT_NOTE_EMIT_STAMP_WARNING,
  getInvoiceUnstampedEmitWarning,
} from "../utils/creditNoteStamping";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { useCreditNoteInvoice } from "../hooks/useCreditNoteInvoice";
import { getCreditNoteInvoiceGate, getCreditNoteInvoiceState } from "../utils/creditNoteInvoiceGate";
import { isEmitConfirmationValid } from "../utils/creditNoteWizard";

interface CreditNoteFormProps {
  /** Cuenta por cobrar de la factura elegida en el Paso 1 del asistente. */
  cuenta: CuentaPorCobrar;
  /** Regresa al Paso 1, descartando lo capturado aquí. */
  onBack: () => void;
  onSuccess: () => void;
  /** Candado del envío, del diálogo (ver `useCreditNoteForm`). */
  submitLockRef: RefObject<boolean>;
  /** El alta pendiente de la lista (`useNotaCreditoPendingCreate`, EC-1110). */
  pendingCreate: NotaCreditoPendingCreate;
}

/**
 * Qué pasa si se emite sobre una factura sin timbrar: en la empresa de
 * Facturama el backend lo rechaza con un `cfdi` sin `nota_credito`, que deja el
 * envío pendiente hasta «Reintentar envío» (EC-1110).
 */
const UNSTAMPED_EMIT_CONSEQUENCE =
  "En ese caso tendrás que reintentar el envío antes de poder corregirla: guárdala como borrador y emítela cuando la factura esté timbrada.";

/** Id del aviso del envío pendiente, para `aria-describedby` de lo que bloquea. */
const PENDING_NOTE_ID = "nota-credito-sin-respuesta-note";

/**
 * Campos numéricos de una línea, para pintarlos sin repetir el mismo bloque.
 * Todos menos `cantidad` son importes: llevan separador de miles (`MoneyInput`).
 */
const LINE_MONEY_FIELDS = [
  { key: "cantidad", label: "Cantidad" },
  { key: "precio_unitario", label: "Precio unitario" },
  { key: "impuesto", label: "Impuesto" },
  { key: "subtotal", label: "Subtotal" },
  { key: "total", label: "Total" },
] as const;

/**
 * Paleta del banner del backend: rojo para un error que no dejó nada registrado
 * (descartable) y ámbar mientras la nota pudo quedar registrada y el envío
 * sigue pendiente (fijo).
 */
const BANNER_TONES = {
  error: {
    box: "border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20",
    icon: "text-red-500",
    text: "text-red-700 dark:text-red-300",
  },
  aviso: {
    box: "border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20",
    icon: "text-amber-500",
    text: "text-amber-800 dark:text-amber-300",
  },
} as const;

/**
 * Paso 2 ("Importes") del alta de nota de crédito: datos, conceptos opcionales,
 * subtotal e impuestos capturados y el total, que es su suma. La factura llega
 * elegida del Paso 1; para cambiarla se regresa (lo capturado se descarta).
 */
export default function CreditNoteForm({
  cuenta,
  onBack,
  onSuccess,
  submitLockRef,
  pendingCreate,
}: CreditNoteFormProps) {
  const {
    form,
    isPending,
    isBlocked,
    lineKeys,
    serverBanner,
    dismissBanner,
    getError,
    clearError,
    addLines,
    removeLine,
    submitAs,
    validateAs,
    retryPendingCreate,
    handleFormSubmit,
    handleReset,
  } = useCreditNoteForm({ cuenta, onSuccess, submitLockRef, pendingCreate });

  const [isLinesPickerOpen, setIsLinesPickerOpen] = useState(false);
  // Confirmación de "Emitir nota" (EC-1110): emitir mueve el saldo de la cuenta
  // por cobrar y puede timbrar un CFDI, como el "Emitir" de la lista.
  const [isEmitConfirmOpen, setIsEmitConfirmOpen] = useState(false);

  // ── Suscripciones reactivas ──────────────────────────────────────────────
  const factura = useStore(form.store, (state) => state.values.factura);
  const facturaFolio = useStore(form.store, (state) => state.values.factura_folio);
  const folio = useStore(form.store, (state) => state.values.folio);
  const monedaCodigo = useStore(form.store, (state) => state.values.moneda_codigo);
  const cxcSaldo = useStore(form.store, (state) => state.values.cxc_saldo);
  const lines = useStore(form.store, (state) => state.values.nota_credito_detalles);
  const subtotal = useStore(form.store, (state) => state.values.subtotal);
  const impuestos = useStore(form.store, (state) => state.values.impuestos);
  // El total NO se captura: es subtotal + impuestos, en centavos, y es lo que
  // viaja en el POST (`buildNotaCreditoPayload`).
  const total = notaCreditoTotal({ subtotal, impuestos });
  // Con qué estatus se está enviando: lo fija `submitAs` justo antes del envío,
  // así que sirve para poner la etiqueta de pendiente en el botón correcto.
  const estatusIntent = useStore(form.store, (state) => state.values.estatus);

  const selectedDetalleIds = lines.map((line) => line.factura_detalle);

  // Estado de la factura elegida, leído FRESCO por id (`useCreditNoteInvoice`).
  // Manda sobre el selector, cuya lista de CxC pudo quedar vieja: una factura
  // cancelada, con su CFDI cancelado o en cancelación, o eliminada no admite la
  // nota ni como borrador; con el timbrado sin confirmar (`cfdi_pendiente`) se
  // guarda un borrador, pero no se emite (el backend volvería con un `cfdi` que
  // bloquea este formulario). Mientras la lectura de ESTA elección no llegue, si
  // falló o si el usuario no puede consultarla (`403`), tampoco se emite. La
  // regla completa vive en `getCreditNoteInvoiceState` / `getCreditNoteInvoiceGate`.
  const { refetch: refetchInvoice, ...invoiceRead } = useCreditNoteInvoice(
    factura > 0 ? factura : null,
  );
  const selectedInvoice = getCreditNoteInvoiceState(invoiceRead);
  const invoiceGate = getCreditNoteInvoiceGate(selectedInvoice, facturaFolio || null);
  const draftBlockReason = invoiceGate.draftBlockReason;
  // Sin el permiso de timbrado, "Emitir nota" queda deshabilitado con su motivo
  // (el backend respondería 403); guardar como borrador sigue disponible.
  // Mientras la sesión carga se deshabilita SIN motivo (`financeWriteBlock`):
  // un admin no debe ver "No tienes permiso…" en el primer frame.
  const { data: session, status: sessionStatus } = useSession();
  const emitPermissionBlock = financeWriteBlock(
    getFinanceWriteState(session?.user, sessionStatus),
    CREDIT_NOTE_EMIT_PERMISSION_REASON,
  );
  // Lo que bloquea los dos botones va primero; después, el permiso de emitir.
  const emitBlockReason =
    draftBlockReason ??
    (emitPermissionBlock.disabled
      ? (emitPermissionBlock.description ?? null)
      : invoiceGate.emitBlockReason);
  // Aviso (no bloqueo) de factura sin timbrar: en la empresa de Facturama el
  // backend rechazaría la emisión con un `cfdi` sin `nota_credito`, que deja
  // este formulario bloqueado (decisión de EC-639); fuera de ella procede.
  const emitDisabled =
    draftBlockReason !== null || emitPermissionBlock.disabled || emitBlockReason !== null;
  // Si emitir se bloquea con la confirmación abierta, se cierra (ajuste de
  // estado durante el render: no hay efecto que sincronizar).
  if (isEmitConfirmOpen && !isEmitConfirmationValid({ requested: true, emitDisabled })) {
    setIsEmitConfirmOpen(false);
  }
  const unstampedWarning =
    !emitDisabled && selectedInvoice.status === "loaded"
      ? getInvoiceUnstampedEmitWarning(selectedInvoice.invoice)
      : null;

  // Suma de los conceptos desglosados. Es SOLO PARA MOSTRAR: no alimenta ningún
  // campo del payload. El importe que se acredita es el total de la nota
  // (subtotal + impuestos), así que esta suma existe para que el usuario vea si
  // el desglose de conceptos cuadra con la nota, no para imponerlo.
  const sumaLineas = centavosAMoneda(sumTotalesDeLineasEnCentavos(lines));

  const bannerTone = BANNER_TONES[isBlocked ? "aviso" : "error"];

  return (
    <>
      {/* El envío implícito del formulario guarda como borrador: con la factura
          bloqueada para borrador tampoco envía. */}
      <form
        onSubmit={(event) => {
          if (draftBlockReason === null) return handleFormSubmit(event);
          event.preventDefault();
          event.stopPropagation();
        }}
        className="w-full"
      >
        {/* Banner del error del backend y aviso del envío pendiente, FUERA del
            `fieldset`: «Reintentar envío» sigue activo con el formulario
            bloqueado. Un error de validación no dejó nada registrado (el
            guardado es atómico), y un rechazo de Facturama con la nota
            `Cancelada` tampoco movió el saldo: rojo y descartable. Mientras el
            envío sigue pendiente (la nota pudo quedar registrada) el banner es
            ámbar y no se descarta. */}
        <div className="space-y-3 mb-6 empty:hidden">
          {serverBanner && (
            <div
              role="alert"
              className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${bannerTone.box}`}
            >
              <InfoIcon className={`w-5 h-5 shrink-0 mt-0.5 ${bannerTone.icon}`} aria-hidden="true" />
              <p className={`flex-1 text-sm ${bannerTone.text}`}>{serverBanner}</p>
              {!isBlocked && (
                <button
                  type="button"
                  onClick={dismissBanner}
                  aria-label="Descartar aviso"
                  className="p-1 rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
                >
                  <RejectIcon className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {isBlocked && (
            <PendingCreateNotice
              id={PENDING_NOTE_ID}
              documento="nota de crédito"
              isRetrying={pendingCreate.isRetrying}
              lastAttempt={pendingCreate.lastAttempt}
              hint={pendingCreate.hint}
              onRetry={retryPendingCreate}
            />
          )}
        </div>

        {/* Con el envío pendiente todo queda de solo lectura: «Reintentar envío»
            manda lo mismo que ya viajó, y capturar otra nota podría duplicarla. */}
        <fieldset disabled={isPending || isBlocked} className="space-y-6">

          {/* ── Factura a acreditar (elegida en el Paso 1) ─────────────── */}
          <FormSection title="Factura a acreditar">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">
                  {facturaFolio || `Factura #${factura}`}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {cuenta.cliente_nombre}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-400 dark:text-slate-500">Saldo por cobrar</p>
                <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-white">
                  {formatMoneyValueOrDash(cxcSaldo, monedaCodigo)}
                </p>
              </div>
            </div>
            {/* Sin poder consultar la factura elegida (no un `404`): se puede
                guardar como borrador, y emitir tras reintentar la consulta. */}
            {invoiceRead.isInitialError && (
              <SectionErrorNotice
                title="No se pudo consultar el estado de la factura"
                message="Puedes guardar la nota como borrador; para emitirla, vuelve a consultar la factura."
                onRetry={refetchInvoice}
                isRetrying={invoiceRead.isFetching}
              />
            )}
            {getError("factura") && (
              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
                {getError("factura")?.message}
              </p>
            )}
            {/* `cliente` NO se captura: se deriva de la factura. Si el backend
                lo rechaza (no coincide con el de la factura), el mensaje se
                pinta aquí, junto a lo que sí lo determina. */}
            {getError("cliente") && (
              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
                {getError("cliente")?.message}
              </p>
            )}
          </FormSection>

          {/* ── Datos del documento ─────────────────────────────────────── */}
          <FormSection
            title="Datos de la nota"
            description="Captura el subtotal y los impuestos de la nota; el total es su suma"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
              <form.Field name="folio">
                {(field) => (
                  // El backend NO autogenera folio: no hay serie detrás de este
                  // documento, así que se captura y queda `null` si se omite.
                  <FormInput
                    label="Folio"
                    placeholder="Folio del documento (opcional)"
                    forceUppercase
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearError("folio");
                    }}
                    error={getError("folio")}
                  />
                )}
              </form.Field>

              <form.Field name="motivo">
                {(field) => (
                  <FormInput
                    label="Motivo"
                    placeholder="Ej. Devolución de mercancía (opcional)"
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearError("motivo");
                    }}
                    error={getError("motivo")}
                  />
                )}
              </form.Field>

              {/* `subtotal` e `impuestos` se capturan y el total es su suma: el
                  backend rechaza una nota cuyo desglose no suma el total
                  (nucleo-erp#1549). No se derivan del total ni de los conceptos
                  (varias tasas, créditos parciales). Un error del backend en
                  `total` deja de valer al corregir cualquiera de los dos. */}
              <form.Field name="subtotal">
                {(field) => (
                  <MoneyInput
                    label="Subtotal"
                    placeholder="0.00"
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onValueChange={(raw) => {
                      field.handleChange(sanitizeDecimalInput(raw, 2));
                      clearError("subtotal");
                      clearError("total");
                    }}
                    error={getError("subtotal")}
                  />
                )}
              </form.Field>

              <form.Field name="impuestos">
                {(field) => (
                  <MoneyInput
                    label="Impuestos"
                    placeholder="0.00"
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onValueChange={(raw) => {
                      field.handleChange(sanitizeDecimalInput(raw, 2));
                      clearError("impuestos");
                      clearError("total");
                    }}
                    error={getError("impuestos")}
                  />
                )}
              </form.Field>

              <div className="md:col-span-2">
                <form.Field name="observaciones">
                  {(field) => (
                    <FormTextarea
                      label="Observaciones"
                      rows={2}
                      placeholder="Notas internas de la nota (opcional)"
                      className={COMPACT_FIELD_CLS}
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearError("observaciones");
                      }}
                      error={getError("observaciones")}
                    />
                  )}
                </form.Field>
              </div>
            </div>
          </FormSection>

          {/* ── Conceptos acreditados ───────────────────────────────────── */}
          <FormSection
            title="Conceptos acreditados (opcional)"
            description="Describe QUÉ se acredita; no cambia el subtotal, los impuestos ni el total de la nota."
          >
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                rounded="full"
                onClick={() => setIsLinesPickerOpen(true)}
              >
                <span className="inline-flex items-center gap-1.5">
                  <PlusIcon className="w-3.5 h-3.5" />
                  Agregar conceptos
                </span>
              </Button>
            </div>

            <div>
              {/* Error a nivel del arreglo (p. ej. conceptos repetidos). */}
              {getError("nota_credito_detalles") && (
                <p className="mb-3 text-sm font-medium text-rose-600 dark:text-rose-400">
                  {getError("nota_credito_detalles")?.message}
                </p>
              )}

              <form.Field name="nota_credito_detalles" mode="array">
                {(arrayField) =>
                  arrayField.state.value.length === 0 ? (
                    // Sin líneas es un documento VÁLIDO: el backend no exige
                    // ninguna y el crédito lo determina el total de la nota.
                    <p className="text-sm text-slate-400 dark:text-slate-500 italic text-center py-8">
                      Sin conceptos desglosados. La nota puede emitirse así.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {arrayField.state.value.map((line, index) => {
                        const lineFormError = getError(
                          `nota_credito_detalles.${index}._form`,
                        );
                        return (
                          <div
                            key={lineKeys[index] ?? index}
                            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-violet-100 dark:bg-violet-500/20 px-2 text-xs font-bold text-violet-700 dark:text-violet-300">
                                  {index + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">
                                    {line.producto_nombre}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Facturado:{" "}
                                    {formatQuantityValue(line.cantidad_facturada)} ·{" "}
                                    {formatMoneyValueOrDash(
                                      line.total_facturado,
                                      monedaCodigo,
                                    )}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeLine(index)}
                                aria-label={`Quitar ${line.producto_nombre}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
                              >
                                <DeleteIcon className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>

                            {lineFormError && (
                              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
                                {lineFormError.message}
                              </p>
                            )}

                            {/* Cinco importes en 3 + 2 (Cantidad / Precio /
                                Impuesto, luego Subtotal / Total): a 860 px
                                cinco columnas no caben con su etiqueta. */}
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                              {LINE_MONEY_FIELDS.map(({ key, label }) => (
                                <form.Field
                                  key={key}
                                  name={`nota_credito_detalles[${index}].${key}`}
                                >
                                  {(field) => {
                                    const onValue = (raw: string) => {
                                      field.handleChange(sanitizeDecimalInput(raw, 2));
                                      clearError(`nota_credito_detalles.${index}.${key}`);
                                    };
                                    const error = getError(
                                      `nota_credito_detalles.${index}.${key}`,
                                    );
                                    return key === "cantidad" ? (
                                      <FormInput
                                        label={label}
                                        inputMode="decimal"
                                        placeholder="0.00"
                                        className={COMPACT_FIELD_CLS}
                                        name={field.name}
                                        value={field.state.value}
                                        onChange={(event) => onValue(event.target.value)}
                                        error={error}
                                      />
                                    ) : (
                                      <MoneyInput
                                        label={label}
                                        placeholder="0.00"
                                        className={COMPACT_FIELD_CLS}
                                        name={field.name}
                                        value={field.state.value}
                                        onValueChange={onValue}
                                        error={error}
                                      />
                                    );
                                  }}
                                </form.Field>
                              ))}
                            </div>
                          </div>
                        );
                      })}

                      {/* Suma de los conceptos, solo para mostrar. NO es el importe
                          que se acredita —ese es el total de la nota, abajo—. Se
                          muestra para que el usuario note si no coinciden; el
                          backend no compara los conceptos con la nota. */}
                      <div className="flex items-center justify-end gap-3 pt-2 text-sm">
                        <span className="text-slate-500 dark:text-slate-400">
                          Suma de los conceptos
                        </span>
                        <span className="tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                          {formatMoneyValueOrDash(sumaLineas, monedaCodigo)}
                        </span>
                      </div>
                    </div>
                  )
                }
              </form.Field>
            </div>
          </FormSection>

          {/* ── Total de la nota (calculado, de solo lectura) ──────────── */}
          <FormSection title="Total de la nota">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <p className="min-w-0 flex-1 text-xs text-slate-500 max-w-md">
                Subtotal más impuestos. Es el importe que se descontará del saldo por
                cobrar de la factura al emitir.
              </p>
              <div className="w-full sm:w-56 text-right">
                <p className="text-xs text-slate-400 dark:text-slate-500">Total</p>
                <p
                  className="text-lg font-bold tabular-nums text-slate-900 dark:text-white"
                  aria-live="polite"
                  data-testid="credit-note-total"
                >
                  {total === null ? "—" : formatMoneyValueOrDash(total, monedaCodigo)}
                </p>
                {getError("total") && (
                  <p role="alert" className="mt-1 text-sm font-medium text-rose-600 dark:text-rose-400">
                    {getError("total")?.message}
                  </p>
                )}
              </div>
            </div>
          </FormSection>

          {/* La confirmación de "Emitir nota" lleva el aviso del timbrado; aquí
              quedan el motivo del bloqueo y el aviso de factura sin timbrar. */}
          {emitBlockReason ? (
            <p
              id="credit-note-emit-block-reason"
              role="status"
              className="mb-3 text-xs font-medium text-amber-700 dark:text-amber-400 text-right"
            >
              {emitBlockReason}
            </p>
          ) : (
            unstampedWarning && (
              <p
                id="credit-note-emit-unstamped-warning"
                role="status"
                className="mb-3 text-xs font-medium text-amber-700 dark:text-amber-400 text-right"
              >
                {`${unstampedWarning} ${UNSTAMPED_EMIT_CONSEQUENCE}`}
              </p>
            )
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <FormSecondaryButton
              label="Regresar"
              onClick={onBack}
              disabled={isPending}
              aria-describedby={isBlocked ? PENDING_NOTE_ID : undefined}
            />
            <FormCancelButton onClick={handleReset} disabled={isPending} />
            {/* Dos salidas explícitas. Guardar como borrador NO toca la cuenta
                por cobrar; emitir aplica el crédito de inmediato y pasa antes
                por una confirmación. El `fieldset` de arriba deshabilita ambos
                mientras hay un envío en vuelo o pendiente, así que la etiqueta
                de pendiente solo hace falta en el que se pulsó. */}
            <FormSubmitButton
              type="button"
              onClick={() => submitAs("Borrador")}
              disabled={draftBlockReason !== null}
              aria-describedby={
                isBlocked
                  ? PENDING_NOTE_ID
                  : draftBlockReason
                    ? "credit-note-emit-block-reason"
                    : undefined
              }
              isPending={isPending && estatusIntent === "Borrador"}
              loadingLabel="Guardando..."
              className="bg-slate-600! hover:bg-slate-700! focus:ring-slate-500!"
            >
              Guardar borrador
            </FormSubmitButton>
            <FormSubmitButton
              type="button"
              onClick={() => {
                if (validateAs("Emitida")) setIsEmitConfirmOpen(true);
              }}
              disabled={emitDisabled}
              aria-describedby={
                isBlocked
                  ? PENDING_NOTE_ID
                  : emitBlockReason
                    ? "credit-note-emit-block-reason"
                    : unstampedWarning && !emitDisabled
                      ? "credit-note-emit-unstamped-warning"
                      : undefined
              }
              isPending={isPending && estatusIntent === "Emitida"}
              loadingLabel="Emitiendo..."
              className="bg-amber-600! hover:bg-amber-700! focus:ring-amber-500!"
            >
              Emitir nota
            </FormSubmitButton>
          </div>
        </fieldset>
      </form>

      <ConfirmDialog
        open={isEmitConfirmOpen}
        onOpenChange={setIsEmitConfirmOpen}
        title="Emitir Nota de Crédito"
        description={`¿Deseas emitir la nota ${folio.trim() || "de crédito"} por ${
          total === null ? "—" : formatMoneyValueOrDash(total, monedaCodigo)
        } sobre la factura ${facturaFolio || `#${factura}`}? Su total se descontará del saldo por cobrar de la factura y podrá marcarla como pagada. Después de emitirla ya no podrá eliminarse. ${CREDIT_NOTE_EMIT_STAMP_WARNING}${
          unstampedWarning ? ` ${unstampedWarning}` : ""
        }`}
        confirmText="Emitir nota"
        cancelText="Volver"
        // Se cierra al confirmar y el envío sigue en el formulario: su botón
        // muestra "Emitiendo..." y el candado del envío corta un segundo clic.
        // Si emitir se bloqueó con ella abierta, no envía.
        onConfirm={() => {
          if (isEmitConfirmationValid({ requested: isEmitConfirmOpen, emitDisabled })) submitAs("Emitida");
        }}
      />

      {/* Selector apilado ENCIMA del formulario, que permanece montado detrás
          para no perder lo capturado. */}
      <InvoiceLinesSelectorDialog
        open={isLinesPickerOpen}
        onOpenChange={setIsLinesPickerOpen}
        facturaId={factura}
        monedaCodigo={monedaCodigo}
        alreadySelectedIds={selectedDetalleIds}
        onConfirm={addLines}
      />
    </>
  );
}
