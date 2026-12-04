"use client";

import type { RefObject } from "react";
import { useStore } from "@tanstack/react-form";
import { FormInput } from "@/src/components/FormInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormTextarea } from "@/src/components/FormTextarea";
import {
  FormCancelButton,
  FormSecondaryButton,
  FormSubmitButton,
} from "@/src/components/FormButtons";
import { Loader } from "@/src/components/Loader";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { InfoIcon, RejectIcon, DeleteIcon } from "@/src/components/Icons";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import { METODO_PAGO_OPTIONS } from "../constants/paymentStatus";
import { centavosAMoneda, sumImportesEnCentavos } from "@/src/utils/sumImportesEnCentavos";
import { usePaymentForm, type PagoSeed } from "../hooks/usePaymentForm";
import type { PagoPendingCreate } from "../hooks/useCreatePago";
import { FormSection } from "@/src/components/FormSection";
import { COMPACT_FIELD_CLS, READ_ONLY_INPUT_CLS } from "@/src/constants/formStyles";

interface PaymentFormProps {
  /** El proveedor y las CxP vigentes que eligió el Paso 1. */
  seed: PagoSeed;
  /** Regresa al Paso 1, descartando lo capturado aquí. */
  onBack: () => void;
  onSuccess: () => void;
  /** Candado del envío, del asistente (ver `usePaymentForm`). */
  submitLockRef: RefObject<boolean>;
  /** Alta pendiente, de la lista (sobrevive a "Regresar" y a cerrar el diálogo). */
  pendingCreate: PagoPendingCreate;
}

/**
 * Paso 2 ("Pago") del alta de un pago: la cuenta bancaria (solo activas en la
 * moneda de las facturas), los datos del pago y el importe de cada línea.
 */
export default function PaymentForm({
  seed,
  onBack,
  onSuccess,
  submitLockRef,
  pendingCreate: listPendingCreate,
}: PaymentFormProps) {
  const {
    form,
    isPending,
    isLoadingFormData,
    isErrorFormData,
    hasActiveBankAccounts,
    bankAccountOptions,
    monedaCodigo,
    lineKeys,
    serverBanner,
    dismissBanner,
    pendingCreate,
    retryPendingCreate,
    getError,
    clearError,
    removeLine,
    handleCuentaChange,
    handleFormSubmit,
    handleReset,
  } = usePaymentForm({ seed, onSuccess, submitLockRef, pendingCreate: listPendingCreate });
  const isBlocked = pendingCreate.isBlocked;

  // ── Suscripciones reactivas ──────────────────────────────────────────────
  const cuentaBancaria = useStore(form.store, (state) => state.values.cuenta_bancaria);
  const lines = useStore(form.store, (state) => state.values.pago_detalles);
  // Sin cuenta activa en la moneda de las facturas no se puede registrar.
  const noMatchingAccount = bankAccountOptions.length === 0;

  // El total es DERIVADO de las líneas — no un campo que el usuario capture —,
  // usando la misma suma en centavos que `buildPagoPayload`, así que lo que se
  // muestra aquí y lo que viaja como `total_pagado` no pueden discrepar.
  const totalCents = sumImportesEnCentavos(lines);

  if (isLoadingFormData) {
    return (
      <Loader
        className="py-12"
        title="Cargando datos"
        message="Cargando cuentas bancarias..."
      />
    );
  }

  // Un catálogo caído NO se pinta como catálogo vacío: se distingue el error de
  // red de la ausencia legítima de datos. Mismo criterio que el alta de traspaso.
  if (isErrorFormData) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          No se pudieron cargar las cuentas bancarias
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          Revisa tu conexión e intenta abrir el diálogo de nuevo.
        </p>
      </div>
    );
  }

  return (
    <>
      <form onSubmit={handleFormSubmit} className="w-full">
        <fieldset disabled={isPending} className="space-y-6">
          {/* Banner de "todo o nada": el alta es atómica, así que ante un error
              del backend NADA quedó registrado. */}
          {serverBanner && (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
              <InfoIcon className="w-5 h-5 text-red-500 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="flex-1 text-sm text-red-700 dark:text-red-300">{serverBanner}</p>
              <button
                type="button"
                onClick={dismissBanner}
                aria-label="Descartar aviso"
                className="p-1 rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
              >
                <RejectIcon className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* ── Cabecera ────────────────────────────────────────────────── */}
          <FormSection
            title="Datos del pago"
            description="Cuenta de origen, fecha y referencia bancaria"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
              <FormInput
                label="Proveedor"
                name="proveedor"
                readOnly
                tabIndex={-1}
                aria-readonly="true"
                value={seed.proveedor.nombre}
                error={getError("proveedor")}
                className={`${COMPACT_FIELD_CLS} ${READ_ONLY_INPUT_CLS}`}
              />

              <div>
                <FormSelect
                  label="Cuenta bancaria de origen"
                  name="cuenta_bancaria"
                  value={String(cuentaBancaria)}
                  onChange={(event) => handleCuentaChange(Number(event.target.value))}
                  error={getError("cuenta_bancaria")}
                  className={COMPACT_FIELD_CLS}
                  disabled={noMatchingAccount}
                  aria-describedby={noMatchingAccount ? "pago-sin-cuenta-note" : undefined}
                >
                  <option value="0" disabled>
                    {noMatchingAccount ? "Sin cuentas disponibles" : "Seleccionar..."}
                  </option>
                  {bankAccountOptions.map((option) => (
                    <option
                      key={option.value}
                      value={option.value}
                      className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                    >
                      {option.label}
                    </option>
                  ))}
                </FormSelect>
                {noMatchingAccount ? (
                  <p
                    id="pago-sin-cuenta-note"
                    className="mt-1.5 text-xs font-medium text-amber-700 dark:text-amber-400"
                  >
                    {hasActiveBankAccounts
                      ? `No hay cuentas bancarias activas en ${monedaCodigo ?? "la moneda de las facturas"}. Da de alta una o regresa y elige facturas en otra moneda.`
                      : "No hay cuentas bancarias activas. Da de alta una para registrar pagos."}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    Solo cuentas activas en {monedaCodigo}, la moneda de las facturas.
                  </p>
                )}
              </div>

              <form.Field name="fecha_pago">
                {(field) => (
                  // Opcional: si se deja vacía, `buildPagoPayload` OMITE la llave
                  // y el backend aplica su default (hoy). Nunca se manda `null`:
                  // el campo no es nullable.
                  <FormInput
                    label="Fecha de pago"
                    type="date"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearError("fecha_pago");
                    }}
                    error={getError("fecha_pago")}
                    className={COMPACT_FIELD_CLS}
                  />
                )}
              </form.Field>

              <form.Field name="metodo_pago">
                {(field) => (
                  <FormSelect
                    label="Método de pago"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(
                        event.target.value as (typeof METODO_PAGO_OPTIONS)[number]["value"],
                      );
                      clearError("metodo_pago");
                    }}
                    error={getError("metodo_pago")}
                    className={COMPACT_FIELD_CLS}
                  >
                    {METODO_PAGO_OPTIONS.map((option) => (
                      <option
                        key={option.value}
                        value={option.value}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {option.label}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field>

              {/* `forceUppercase` en ambas referencias: son texto corto
                  alfanumérico, la misma clase de campo que `numero_cliente` o
                  `convenio`. JUICIO: si alguna vez se concilian contra el estado
                  de cuenta comparando carácter a carácter y el banco distingue
                  mayúsculas, esta normalización sería lossy y habría que
                  quitarla — hoy no hay conciliación automática que lo exija. */}
              <form.Field name="referencia">
                {(field) => (
                  <FormInput
                    label="Referencia"
                    placeholder="Ej. SPEI 1234 (opcional)"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearError("referencia");
                    }}
                    error={getError("referencia")}
                    className={COMPACT_FIELD_CLS}
                  />
                )}
              </form.Field>

              <form.Field name="referencia_operacion">
                {(field) => (
                  <FormInput
                    label="Referencia de operación"
                    placeholder="Folio del banco (opcional)"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearError("referencia_operacion");
                    }}
                    error={getError("referencia_operacion")}
                    className={COMPACT_FIELD_CLS}
                  />
                )}
              </form.Field>

              <div className="md:col-span-2">
                <form.Field name="observaciones">
                  {(field) => (
                    <FormTextarea
                      label="Observaciones"
                      rows={2}
                      placeholder="Notas internas del pago (opcional)"
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearError("observaciones");
                      }}
                      error={getError("observaciones")}
                      className={COMPACT_FIELD_CLS}
                    />
                  )}
                </form.Field>
              </div>
            </div>
          </FormSection>

          {/* ── Líneas: CxP aplicadas ───────────────────────────────────── */}
          <FormSection
            title="Cuentas por pagar aplicadas"
            description="Las facturas que cubre este pago y cuánto se aplica a cada una. Para agregar otras, regresa al paso anterior."
          >

            <div>
              {/* Error a nivel del arreglo (p. ej. "Agrega al menos una cuenta"). */}
              {getError("pago_detalles") && (
                <p className="mb-3 text-sm font-medium text-rose-600 dark:text-rose-400">
                  {getError("pago_detalles")?.message}
                </p>
              )}

              <form.Field name="pago_detalles" mode="array">
                {(arrayField) =>
                  arrayField.state.value.length === 0 ? (
                    <p className="text-sm text-slate-400 dark:text-slate-500 italic text-center py-8">
                      Sin cuentas por pagar: regresa al paso anterior para elegirlas.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {arrayField.state.value.map((line, index) => {
                        const lineFormError = getError(`pago_detalles.${index}._form`);
                        return (
                          <div
                            key={lineKeys[index] ?? index}
                            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-sky-100 dark:bg-sky-500/20 px-2 text-xs font-bold text-sky-700 dark:text-sky-300">
                                  {index + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">
                                    {line.factura_folio}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Saldo{" "}
                                    {formatMoneyValueOrDash(
                                      line.saldo,
                                      line.moneda_codigo,
                                    )}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeLine(index)}
                                aria-label={`Quitar ${line.factura_folio}`}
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

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <form.Field
                                name={`pago_detalles[${index}].importe_aplicado`}
                              >
                                {(field) => (
                                  <FormInput
                                    label="Importe a aplicar"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    name={field.name}
                                    value={field.state.value}
                                    onChange={(event) => {
                                      // Dinero: se sanea a 2 decimales con el
                                      // helper compartido. NO se clampa al saldo
                                      // al teclear —eso impediría corregir un
                                      // número a medio escribir—; el techo lo
                                      // valida el `superRefine` de la línea y lo
                                      // reconfirma el backend.
                                      field.handleChange(
                                        sanitizeDecimalInput(event.target.value, 2),
                                      );
                                      clearError(
                                        `pago_detalles.${index}.importe_aplicado`,
                                      );
                                    }}
                                    error={getError(
                                      `pago_detalles.${index}.importe_aplicado`,
                                    )}
                                    className={COMPACT_FIELD_CLS}
                                  />
                                )}
                              </form.Field>

                              <form.Field name={`pago_detalles[${index}].observaciones`}>
                                {(field) => (
                                  <FormInput
                                    label="Observaciones de la línea"
                                    placeholder="Opcional"
                                    name={field.name}
                                    value={field.state.value}
                                    onChange={(event) => {
                                      field.handleChange(event.target.value);
                                      clearError(
                                        `pago_detalles.${index}.observaciones`,
                                      );
                                    }}
                                    error={getError(
                                      `pago_detalles.${index}.observaciones`,
                                    )}
                                    className={COMPACT_FIELD_CLS}
                                  />
                                )}
                              </form.Field>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                }
              </form.Field>

              {/* Total derivado. No es un campo editable: es la suma de las
                  líneas y es exactamente lo que viaja como `total_pagado`. La
                  llave sirve además de destino para el error de cuadre que el
                  backend reporta en `total_pagado`. */}
              <div className="mt-6 flex items-center justify-end gap-4 border-t border-slate-100 dark:border-white/5 pt-4">
                <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                  Total del pago
                </span>
                <span className="text-2xl font-bold tabular-nums text-slate-800 dark:text-white">
                  {formatMoneyValueOrDash(centavosAMoneda(totalCents), monedaCodigo)}
                </span>
              </div>
              {getError("total_pagado") && (
                <p className="mt-2 text-right text-sm font-medium text-rose-600 dark:text-rose-400">
                  {getError("total_pagado")?.message}
                </p>
              )}
            </div>
          </FormSection>

          {isBlocked && (
            <PendingCreateNotice
              id="pago-sin-respuesta-note"
              documento="pago"
              isRetrying={pendingCreate.isRetrying}
              lastAttempt={pendingCreate.lastAttempt}
              hint={pendingCreate.hint}
              onRetry={retryPendingCreate}
            />
          )}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {/* Ni a media petición (el candado se toma antes de que `isPending`
                se pinte) ni sin respuesta confirmada: volver a entrar al paso
                permitiría reenviar el mismo pago. */}
            <FormSecondaryButton
              label="Regresar"
              onClick={() => {
                if (submitLockRef.current || isBlocked) return;
                onBack();
              }}
              disabled={isPending || isBlocked}
              aria-describedby={isBlocked ? "pago-sin-respuesta-note" : undefined}
            />
            <FormCancelButton onClick={handleReset} disabled={isPending} />
            <FormSubmitButton
              isPending={isPending}
              disabled={isBlocked || noMatchingAccount}
              aria-describedby={
                [
                  isBlocked && "pago-sin-respuesta-note",
                  noMatchingAccount && "pago-sin-cuenta-note",
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              loadingLabel="Registrando..."
            >
              Registrar pago
            </FormSubmitButton>
          </div>
        </fieldset>
      </form>

    </>
  );
}
