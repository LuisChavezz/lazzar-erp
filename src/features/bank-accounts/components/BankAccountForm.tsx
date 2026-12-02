"use client";

import type { RefObject } from "react";

import { FormInput } from "@/src/components/FormInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormTextarea } from "@/src/components/FormTextarea";
import { FormCancelButton, FormSubmitButton } from "@/src/components/FormButtons";
import { FormSection } from "@/src/components/FormSection";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
// Un blur hacia «Cerrar», la X o «Limpiar» no valida el campo: el aviso
// movería el botón y el primer clic no llegaría (`isBlurTowardDismiss`).
import { isBlurTowardDismiss } from "@/src/utils/blurValidation";
import { CuentaBancaria } from "../interfaces/bank-account.interface";
import { useBankAccountForm } from "../hooks/useBankAccountForm";

const GRID_CLS = "grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3";

interface BankAccountFormProps {
  onSuccess: () => void;
  accountToEdit?: CuentaBancaria | null;
  /** Candado del envío, del diálogo (ver `useBankAccountForm`). */
  submitLockRef: RefObject<boolean>;
}

/**
 * Formulario en dos bloques (`FormSection`, ver `DIALOG_WIDTH_SECTIONED_FORM`):
 * la cuenta como registro del catálogo —cómo se llama, de qué banco y en qué
 * moneda, de quién es— y los identificadores con que el banco la reconoce
 * (número, CLABE, cliente, convenio, sucursal), que solo se consultan al operar.
 */
export default function BankAccountForm({
  onSuccess,
  accountToEdit,
  submitLockRef,
}: BankAccountFormProps) {
  const {
    form,
    formRef,
    isPending,
    bankOptions,
    isLoadingBanks,
    currencies,
    isLoadingCurrencies,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  } = useBankAccountForm({
    onSuccess,
    accountToEdit,
    submitLockRef,
  });

  return (
    <form ref={formRef} onSubmit={handleFormSubmit} className="w-full">
      <fieldset disabled={isPending} className="space-y-5 group-disabled:opacity-50">
        <FormSection title="Cuenta" description="Alias, banco, moneda, titular y apertura">
          <div className={GRID_CLS}>
            <div className="group/field md:col-span-2">
              <form.Field name="alias">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Alias de la Cuenta"
                    placeholder="Ej. Cuenta Nómina BBVA"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("alias");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("alias", field.state.value);
                    }}
                    error={getError("alias")}
                  />
                )}
              </form.Field>
            </div>

            <div className="group/field">
              <form.Field name="banco">
                {(field) => (
                  <FormSelect
                    className={COMPACT_FIELD_CLS}
                    label="Banco"
                    name={field.name}
                    value={String(field.state.value)}
                    onChange={(event) => {
                      field.handleChange(Number(event.target.value));
                      clearFieldErrors("banco");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("banco", field.state.value);
                    }}
                    error={getError("banco")}
                  >
                    <option value="0" disabled>
                      {isLoadingBanks ? "Cargando bancos..." : "Seleccionar..."}
                    </option>
                    {/* Solo bancos activos, más el ya elegido aunque esté
                        inactivo (ver `bankSelectorOptions`). */}
                    {bankOptions.map((option) => (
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
            </div>

            <div className="group/field">
              <form.Field name="moneda">
                {(field) => (
                  <FormSelect
                    className={COMPACT_FIELD_CLS}
                    label="Moneda"
                    name={field.name}
                    value={String(field.state.value)}
                    onChange={(event) => {
                      field.handleChange(Number(event.target.value));
                      clearFieldErrors("moneda");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("moneda", field.state.value);
                    }}
                    error={getError("moneda")}
                  >
                    <option value="0" disabled>
                      {isLoadingCurrencies ? "Cargando monedas..." : "Seleccionar..."}
                    </option>
                    {currencies.map((moneda) => (
                      <option
                        key={moneda.id}
                        value={moneda.id}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {`${moneda.codigo_iso} — ${moneda.nombre}`}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field>
            </div>

            <div className="group/field">
              <form.Field name="titular">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Titular"
                    placeholder="Ej. Empresa Principal SA de CV (opcional)"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("titular");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("titular", field.state.value);
                    }}
                    error={getError("titular")}
                  />
                )}
              </form.Field>
            </div>

            <div className="group/field">
              <form.Field name="fecha_apertura">
                {(field) => (
                  // `<input type="date">` plano: no hay selector de fechas
                  // compartido en el proyecto. Sin `forceUppercase` — el
                  // transform llama a `setSelectionRange`, que en un input de
                  // tipo date no aplica.
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Fecha de Apertura"
                    type="date"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("fecha_apertura");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("fecha_apertura", field.state.value);
                    }}
                    error={getError("fecha_apertura")}
                  />
                )}
              </form.Field>
            </div>

            {/*
              `saldo_actual` NO se captura: lo mantienen `PagoService` y
              `CobroService` del backend al aplicar documentos. Editarlo a mano
              lo desincronizaría del historial de movimientos, así que solo se
              muestra (listado y resumen), nunca se edita.
            */}
          </div>
        </FormSection>

        <FormSection title="Datos bancarios" description="Identificadores ante el banco y observaciones">
          <div className={GRID_CLS}>
            {/*
              `numero_cuenta` y `clabe` van SIN `forceUppercase`: son
              identificadores numéricos, donde el transform no puede cambiar
              nada y solo agregaría ruido — la convención del proyecto excluye
              los campos numéricos.
            */}

            <div className="group/field">
              <form.Field name="numero_cuenta">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Número de Cuenta"
                    placeholder="Ej. 0123456789"
                    inputMode="numeric"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("numero_cuenta");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("numero_cuenta", field.state.value);
                    }}
                    error={getError("numero_cuenta")}
                  />
                )}
              </form.Field>
            </div>

            <div className="group/field">
              <form.Field name="clabe">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="CLABE"
                    placeholder="18 dígitos (opcional)"
                    inputMode="numeric"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("clabe");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("clabe", field.state.value);
                    }}
                    error={getError("clabe")}
                  />
                )}
              </form.Field>
            </div>

            <div className="group/field">
              <form.Field name="numero_cliente">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Número de Cliente"
                    placeholder="Opcional"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("numero_cliente");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("numero_cliente", field.state.value);
                    }}
                    error={getError("numero_cliente")}
                  />
                )}
              </form.Field>
            </div>

            <div className="group/field">
              <form.Field name="convenio">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Convenio"
                    placeholder="Opcional"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("convenio");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("convenio", field.state.value);
                    }}
                    error={getError("convenio")}
                  />
                )}
              </form.Field>
            </div>

            <div className="group/field md:col-span-2">
              <form.Field name="sucursal_bancaria">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    // Sucursal DEL BANCO, texto libre. NO es la sucursal de la
                    // empresa (`nucleo.Sucursal`): el modelo la declara
                    // `CharField`, así que no lleva selector de catálogo.
                    label="Sucursal Bancaria"
                    placeholder="Ej. Sucursal Centro (opcional)"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("sucursal_bancaria");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("sucursal_bancaria", field.state.value);
                    }}
                    error={getError("sucursal_bancaria")}
                  />
                )}
              </form.Field>
            </div>

            <div className="group/field md:col-span-2">
              <form.Field name="observaciones">
                {(field) => (
                  <FormTextarea
                    className={COMPACT_FIELD_CLS}
                    label="Observaciones"
                    rows={3}
                    placeholder="Notas internas sobre la cuenta (opcional)"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("observaciones");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("observaciones", field.state.value);
                    }}
                    error={getError("observaciones")}
                  />
                )}
              </form.Field>
            </div>
          </div>
        </FormSection>

        <div className="flex justify-end gap-3 pt-1">
          <FormCancelButton onClick={handleReset} disabled={isPending} />
          <FormSubmitButton isPending={isPending} loadingLabel="Guardando...">
            {accountToEdit ? "Actualizar Cuenta" : "Registrar Cuenta"}
          </FormSubmitButton>
        </div>
      </fieldset>
    </form>
  );
}
