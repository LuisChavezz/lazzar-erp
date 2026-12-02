"use client";

import type { RefObject } from "react";

import { FormInput } from "@/src/components/FormInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormToggle } from "@/src/components/FormToggle";
import { FormCancelButton, FormSubmitButton } from "@/src/components/FormButtons";
import { FormSection } from "@/src/components/FormSection";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
// Un blur hacia «Cerrar», la X o «Limpiar» no valida el campo: el aviso
// movería el botón y el primer clic no llegaría (`isBlurTowardDismiss`).
import { isBlurTowardDismiss } from "@/src/utils/blurValidation";
import { CUENTA_CONTABLE_TIPOS } from "../constants/chartOfAccountTipo";
import type { CuentaContable } from "../interfaces/chart-of-account.interface";
import { useChartOfAccountForm } from "../hooks/useChartOfAccountForm";

interface ChartOfAccountFormProps {
  onSuccess: () => void;
  cuentaToEdit?: CuentaContable | null;
  /** Candado del envío, del diálogo (ver `useChartOfAccountForm`). */
  submitLockRef: RefObject<boolean>;
}

const GRID_CLS = "grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3";

/**
 * Alta y edición de una cuenta contable.
 *
 * NO se capturan aquí:
 *  - `empresa`: la resuelve el backend.
 *  - `cuenta_padre`: fuera del alcance de esta fase. Como la edición usa PATCH y
 *    el payload no lo incluye, una cuenta que ya tenga padre lo CONSERVA.
 *  - `activo`: se administra desde la acción "Activar"/"Desactivar" de la fila,
 *    por el mismo motivo — lo que no viaja en el PATCH no cambia.
 *
 * Una sola pantalla en dos bloques (`FormSection`, ver
 * `DIALOG_WIDTH_SECTIONED_FORM`): la cuenta y su lugar en el catálogo.
 */
export default function ChartOfAccountForm({
  onSuccess,
  cuentaToEdit,
  submitLockRef,
}: ChartOfAccountFormProps) {
  const {
    form,
    formRef,
    isPending,
    isEditing,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  } = useChartOfAccountForm({ onSuccess, cuentaToEdit, submitLockRef });

  return (
    <form ref={formRef} onSubmit={handleFormSubmit} className="w-full">
      <fieldset disabled={isPending} className="space-y-5 group-disabled:opacity-50">
        <FormSection title="Cuenta" description="Nombre, código y tipo">
          <div className={GRID_CLS}>
            <div className="md:col-span-2">
              <form.Field name="nombre">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Nombre de la Cuenta"
                    placeholder="Ej. Bancos moneda nacional"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("nombre");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("nombre", field.state.value);
                    }}
                    error={getError("nombre")}
                  />
                )}
              </form.Field>
            </div>

            <div>
              <form.Field name="codigo">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Código"
                    placeholder="Ej. 1100"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("codigo");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("codigo", field.state.value);
                    }}
                    error={getError("codigo")}
                  />
                )}
              </form.Field>
              {!getError("codigo") && (
                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  No puede repetirse en el catálogo de la empresa.
                </p>
              )}
            </div>

            <div>
              <form.Field name="tipo">
                {(field) => (
                  <FormSelect
                    className={COMPACT_FIELD_CLS}
                    label="Tipo"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      // El valor del `<option>` ES el del enum del backend.
                      field.handleChange(
                        event.target.value as (typeof CUENTA_CONTABLE_TIPOS)[number],
                      );
                      clearFieldErrors("tipo");
                    }}
                    error={getError("tipo")}
                  >
                    {CUENTA_CONTABLE_TIPOS.map((tipo) => (
                      <option
                        key={tipo}
                        value={tipo}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {tipo}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field>
            </div>
          </div>
        </FormSection>

        <FormSection title="Estructura" description="Nivel en el catálogo y si recibe asientos">
          <div className={GRID_CLS}>
            <div>
              <form.Field name="nivel">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Nivel"
                    inputMode="numeric"
                    placeholder="Ej. 1"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      // El valor entra CRUDO y lo juzga el esquema (`^\d+$`), igual
                      // que `numero_cuenta`/`clabe` en cuentas bancarias o `nss` en
                      // empleados. NO se filtran los no-dígitos: quitarlos pegaría
                      // los que quedan y convertiría un decimal en otro entero
                      // —"2.5" se guardaría como 25—, un nivel que el usuario nunca
                      // capturó y que el esquema ya no podría rechazar porque sería
                      // válido. Así, "2.5" llega tal cual y el campo avisa.
                      field.handleChange(event.target.value);
                      clearFieldErrors("nivel");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("nivel", field.state.value);
                    }}
                    error={getError("nivel")}
                  />
                )}
              </form.Field>
            </div>

            <div>
              <form.Field name="acepta_movimientos">
                {(field) => (
                  <FormToggle
                    label="Acepta movimientos"
                    description={
                      field.state.value
                        ? "Admite asientos directos en una póliza"
                        : "Cuenta de agrupación: solo suma a sus hijas"
                    }
                    name={field.name}
                    checked={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.checked);
                      clearFieldErrors("acepta_movimientos");
                    }}
                    error={getError("acepta_movimientos")}
                  />
                )}
              </form.Field>
            </div>
          </div>
        </FormSection>

        <div className="flex justify-end gap-3 pt-1">
          <FormCancelButton onClick={handleReset} disabled={isPending} />
          <FormSubmitButton isPending={isPending} loadingLabel="Guardando...">
            {isEditing ? "Actualizar Cuenta" : "Registrar Cuenta"}
          </FormSubmitButton>
        </div>
      </fieldset>
    </form>
  );
}
