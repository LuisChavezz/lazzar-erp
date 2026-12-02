"use client";

import type { RefObject } from "react";
import { FormInput } from "@/src/components/FormInput";
import { FormTextarea } from "@/src/components/FormTextarea";
import { FormCancelButton, FormSubmitButton } from "@/src/components/FormButtons";
import { FormSection } from "@/src/components/FormSection";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
// Un blur hacia «Cerrar», la X o «Limpiar» no valida el campo: el aviso
// movería el botón y el primer clic no llegaría (`isBlurTowardDismiss`).
import { isBlurTowardDismiss } from "@/src/utils/blurValidation";
import { Banco } from "../interfaces/bank.interface";
import { useBankForm } from "../hooks/useBankForm";

const GRID_CLS = "grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3";

interface BankFormProps {
  onSuccess: () => void;
  bankToEdit?: Banco | null;
  /** Candado del envío, del diálogo (ver `useBankForm`). */
  submitLockRef: RefObject<boolean>;
}

/**
 * Alta y edición de un banco en una sola pantalla, en dos bloques
 * (`FormSection`, ver `DIALOG_WIDTH_SECTIONED_FORM`): cómo se identifica el
 * banco y sus notas internas.
 */
export default function BankForm({ onSuccess, bankToEdit, submitLockRef }: BankFormProps) {
  const {
    form,
    formRef,
    isPending,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  } = useBankForm({ onSuccess, bankToEdit, submitLockRef });

  return (
    <form ref={formRef} onSubmit={handleFormSubmit} className="w-full">
      <fieldset disabled={isPending} className="space-y-5 group-disabled:opacity-50">
        <FormSection title="Banco" description="Nombre, código y SWIFT">
          <div className={GRID_CLS}>
            <div className="group/field md:col-span-2">
              <form.Field name="nombre">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Nombre del Banco"
                    placeholder="Ej. BBVA"
                    forceUppercase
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

            <div className="group/field">
              <form.Field name="codigo">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="Código"
                    placeholder="Ej. 012"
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
            </div>

            <div className="group/field">
              <form.Field name="swift">
                {(field) => (
                  <FormInput
                    className={COMPACT_FIELD_CLS}
                    label="SWIFT / BIC"
                    placeholder="Ej. BCMRMXMM (opcional)"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("swift");
                    }}
                    onBlur={(event) => {
                      field.handleBlur();
                      if (!isBlurTowardDismiss(event)) validateField("swift", field.state.value);
                    }}
                    error={getError("swift")}
                  />
                )}
              </form.Field>
            </div>
            {/*
              El estatus (`activo`) NO se captura aquí: se administra desde la
              acción "Activar"/"Desactivar" de la fila. Como la edición usa
              PATCH y este payload no incluye `activo`, guardar el formulario
              conserva el estatus actual.
            */}
          </div>
        </FormSection>

        <FormSection title="Observaciones" description="Notas internas sobre el banco">
          <div className="group/field">
            <form.Field name="observaciones">
              {(field) => (
                <FormTextarea
                  className={COMPACT_FIELD_CLS}
                  label="Observaciones"
                  rows={3}
                  placeholder="Notas internas sobre el banco (opcional)"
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
        </FormSection>

        <div className="flex justify-end gap-3 pt-1">
          <FormCancelButton onClick={handleReset} disabled={isPending} />
          <FormSubmitButton isPending={isPending} loadingLabel="Guardando...">
            {bankToEdit ? "Actualizar Banco" : "Registrar Banco"}
          </FormSubmitButton>
        </div>
      </fieldset>
    </form>
  );
}
