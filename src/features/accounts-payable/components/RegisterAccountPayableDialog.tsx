"use client";

import { useState } from "react";
import type { RefObject } from "react";
import { Dialog } from "@radix-ui/themes";
import { StepWizardDialog } from "@/src/components/StepWizardDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { FormInput } from "@/src/components/FormInput";
import { FormTextarea } from "@/src/components/FormTextarea";
import {
  FormCancelButton,
  FormSecondaryButton,
  FormSubmitButton,
} from "@/src/components/FormButtons";
import { CxpIcon, InfoIcon, RefreshIcon, RejectIcon } from "@/src/components/Icons";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { COMPACT_FIELD_CLS, READ_ONLY_INPUT_CLS } from "@/src/constants/formStyles";
import { DIALOG_WIDTH_FORM } from "@/src/constants/dialogWidths";
import {
  ACCOUNT_PAYABLE_WIZARD_STEPS,
  ACCOUNT_PAYABLE_WIZARD_STEP_LABELS,
  type AccountPayableWizardStep,
} from "../constants/accountPayableWizard";
import { useAccountPayableForm } from "../hooks/useAccountPayableForm";
import { createCuentaPorPagarMutationKey } from "../hooks/useCreateCuentaPorPagar";
import type { FacturaProveedorBase } from "../interfaces/factura-proveedor.interface";
import {
  AccountPayableInvoiceStep,
  type AccountPayableInvoiceSelection,
} from "./AccountPayableInvoiceStep";

/** Campo de solo lectura del Paso 2: sale de la factura elegida. */
const READ_ONLY_FIELD_CLS = `${COMPACT_FIELD_CLS} ${READ_ONLY_INPUT_CLS}`;

/**
 * Paso 2 ("Datos") del alta manual de CxP: proveedor, factura, total y moneda
 * de solo lectura (salen de la factura y el backend exige que coincidan), el
 * vencimiento precargado con el de la factura y las observaciones.
 */
function AccountPayableDataStep({
  factura,
  onBack,
  onSuccess,
  submitLockRef,
}: {
  factura: FacturaProveedorBase;
  onBack: () => void;
  onSuccess: () => void;
  submitLockRef: RefObject<boolean>;
}) {
  const {
    form,
    formRef,
    isPending,
    serverError,
    dismissServerError,
    retrySubmit,
    getError,
    clearErrors,
    handleFormSubmit,
    handleReset,
  } = useAccountPayableForm({ factura, onSuccess, submitLockRef });

  // Salen de la factura y no cambian dentro del paso.
  const { proveedor_nombre: proveedorNombre, total, moneda_codigo: monedaCodigo } = factura;

  // Si el aviso de "Selecciona la factura" ya está bajo la factura, no se repite
  // bajo el total: los dos salen de la misma elección.
  const totalError = getError("factura_proveedor") ? undefined : getError("total");

  return (
    <form ref={formRef} onSubmit={handleFormSubmit} className="w-full">
      <fieldset disabled={isPending} className="space-y-5">
        {/* Banner del backend. Un 409 es de REINTENTO (ámbar, con botón): nada
            que corregir, otra operación tenía la factura bloqueada. Cualquier
            otro rechazo es rojo y exige corregir antes de reenviar. */}
        {serverError &&
          (serverError.canRetry ? (
            <div className="flex flex-wrap items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 px-4 py-3">
              <InfoIcon className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="flex-1 min-w-48 text-sm text-amber-800 dark:text-amber-300">
                {serverError.message}
              </p>
              <Button type="button" variant="secondary" rounded="full" onClick={retrySubmit}>
                <RefreshIcon className="w-3.5 h-3.5" aria-hidden="true" />
                Reintentar
              </Button>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20 px-4 py-3">
              <InfoIcon className="w-5 h-5 text-red-500 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="flex-1 text-sm text-red-700 dark:text-red-300">
                {serverError.message}
              </p>
              <button
                type="button"
                onClick={dismissServerError}
                aria-label="Descartar aviso"
                className="p-1 rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
              >
                <RejectIcon className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ))}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
          <FormInput
              label="Proveedor"
              name="proveedor"
              readOnly
              tabIndex={-1}
              aria-readonly="true"
              value={proveedorNombre || `Proveedor #${factura.proveedor}`}
              error={getError("proveedor")}
              className={READ_ONLY_FIELD_CLS}
            />

            <FormInput
              label="Factura"
              name="factura_proveedor"
              readOnly
              tabIndex={-1}
              aria-readonly="true"
              value={factura.folio || `Factura #${factura.id}`}
              error={getError("factura_proveedor")}
              className={READ_ONLY_FIELD_CLS}
            />

            {/* `total` NO se captura: es el de la factura, y el backend exige
                que coincidan. */}
            <FormInput
              label="Total de la factura"
              name="total"
              readOnly
              tabIndex={-1}
              aria-readonly="true"
              value={formatMoneyValueOrDash(total, monedaCodigo)}
              error={totalError}
              className={READ_ONLY_FIELD_CLS}
            />

            <FormInput
              label="Moneda"
              name="moneda"
              readOnly
              tabIndex={-1}
              aria-readonly="true"
              value={monedaCodigo ?? "—"}
              className={READ_ONLY_FIELD_CLS}
            />

            <form.Field name="fecha_vencimiento">
              {(field) => (
                <FormInput
                  label="Fecha de vencimiento"
                  type="date"
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => {
                    field.handleChange(event.target.value);
                    clearErrors("fecha_vencimiento");
                  }}
                  error={getError("fecha_vencimiento")}
                  className={COMPACT_FIELD_CLS}
                />
              )}
            </form.Field>

            <p className="md:col-span-2 -mt-2 text-xs text-slate-500 dark:text-slate-400">
              El vencimiento se precarga con el de la factura. Si lo dejas vacío, la
              cuenta toma el de la factura.
            </p>

            <div className="md:col-span-2">
              <form.Field name="observaciones">
                {(field) => (
                  // Sin `forceUppercase`: texto libre, igual que las
                  // observaciones del resto de finanzas.
                  <FormTextarea
                    label="Observaciones"
                    rows={2}
                    placeholder="Notas internas de la cuenta (opcional)"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearErrors("observaciones");
                    }}
                    error={getError("observaciones")}
                    className={COMPACT_FIELD_CLS}
                  />
                )}
              </form.Field>
            </div>
          </div>

        <p className="px-1 text-xs text-slate-500 dark:text-slate-400">
          La cuenta nace con saldo igual al total y estatus Pendiente. Su saldo solo
          lo mueven los pagos.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          {/* El candado se toma antes de que `isPending` se pinte: sin revisarlo,
              un clic justo después de enviar saldría del paso a media petición. */}
          <FormSecondaryButton
            label="Regresar"
            onClick={() => {
              if (submitLockRef.current) return;
              onBack();
            }}
            disabled={isPending}
          />
          <FormCancelButton onClick={handleReset} disabled={isPending} />
          <FormSubmitButton isPending={isPending} loadingLabel="Registrando...">
            Registrar cuenta
          </FormSubmitButton>
        </div>
      </fieldset>
    </form>
  );
}

/**
 * RegisterAccountPayableDialog
 *
 * Alta manual de una cuenta por pagar a partir de una factura de proveedor, como
 * asistente de dos pasos en el formato del alta de factura (`StepWizardDialog`):
 *  1. "Factura": el proveedor y una factura `Registrada` sin cuenta por pagar.
 *  2. "Datos": vencimiento y observaciones; proveedor, total y moneda salen de
 *     la factura.
 *
 * Es un flujo de RECUPERACIÓN, no el alta principal: toda factura que llega a
 * `Registrada` genera su CxP sola en el backend, así que el Paso 1 solo tiene
 * facturas cuando alguien borró la CxP de una (un DELETE sin pagos la borra).
 * Por eso el disparador es un botón secundario con etiqueta de "faltante", no el
 * botón primario de la pantalla — pero sigue visible, porque el caso es real.
 *
 * Vive en el `actionButton` del listado: `DataTable` mantiene su toolbar montado,
 * así que el botón sigue disponible durante la carga y ante un error del listado.
 * Regresar al Paso 1 descarta lo capturado en el 2; mientras el alta viaja el
 * diálogo no se cierra.
 */
export function RegisterAccountPayableDialog() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <StepWizardDialog
      title={
        <DialogHeader
          title="Registrar CxP faltante"
          subtitle="Para una factura registrada cuya cuenta por pagar se eliminó"
          statusColor="rose"
          icon={CxpIcon}
        />
      }
      open={isOpen}
      onOpenChange={setIsOpen}
      maxWidth={DIALOG_WIDTH_FORM}
      trigger={
        <Button
          variant="secondary"
          rounded="full"
          title="Las facturas registradas generan su CxP solas; usa esto solo si a una le falta"
        >
          Registrar CxP faltante
        </Button>
      }
      steps={ACCOUNT_PAYABLE_WIZARD_STEPS}
      labels={ACCOUNT_PAYABLE_WIZARD_STEP_LABELS}
      submitMutationKey={createCuentaPorPagarMutationKey}
      // Solo para lectores de pantalla: sin descripción, Radix avisa en la consola.
      intro={
        <Dialog.Description className="sr-only">
          Elige la factura de proveedor sin cuenta por pagar y captura el vencimiento.
        </Dialog.Description>
      }
    >
      {(wizard) => <AccountPayableWizard {...wizard} onCreated={() => setIsOpen(false)} />}
    </StepWizardDialog>
  );
}

function AccountPayableWizard({
  currentStep,
  goToStep,
  submitLockRef,
  onCreated,
}: {
  currentStep: AccountPayableWizardStep;
  goToStep: (step: AccountPayableWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  onCreated: () => void;
}) {
  // Lo elegido en el Paso 1: se conserva al regresar. Al continuar, la factura
  // se reemplaza por su fila VIGENTE, que es la que usa el Paso 2.
  const [selection, setSelection] = useState<AccountPayableInvoiceSelection>({
    proveedor: 0,
    factura: null,
  });

  if (currentStep === "step-2" && selection.factura) {
    return (
      <AccountPayableDataStep
        factura={selection.factura}
        onBack={() => goToStep("step-1")}
        onSuccess={onCreated}
        submitLockRef={submitLockRef}
      />
    );
  }
  return (
    <AccountPayableInvoiceStep
      selection={selection}
      onChange={setSelection}
      onContinue={(factura) => {
        setSelection((prev) => ({ ...prev, factura }));
        goToStep("step-2");
      }}
    />
  );
}
