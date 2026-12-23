"use client";

import { FormInput } from "../../../components/FormInput";
import { FormSelect } from "../../../components/FormSelect";
import { FormCancelButton, FormSubmitButton } from "../../../components/FormButtons";
import { BuildingIcon, MapPinIcon } from "../../../components/Icons";
import type { SessionCompany } from "@/src/features/workspace/hooks/useSessionCompany";
import { SIN_EMPRESA_BLOCK_MESSAGE } from "@/src/features/workspace/utils/sessionCompanyMessages";
import { Warehouse } from "../interfaces/warehouse.interface";
import { useWarehouseForm } from "../hooks/useWarehouseForm";
import { branchSelectOptions, NO_BRANCH } from "../../branches/utils/branchSelectOptions";

/** Texto bajo el select de sucursal mientras carga la lista o si falló. */
const BRANCH_STATUS_ID = "warehouse-branch-status";

/** Texto rojo con "Reintentar", junto al select de sucursal. */
function BranchStatusError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p id={BRANCH_STATUS_ID} role="alert" className="mt-1 ml-1 text-xs text-red-600 dark:text-red-400">
      {message}{" "}
      <button type="button" onClick={onRetry} className="font-semibold underline cursor-pointer">
        Reintentar
      </button>
    </p>
  );
}

/**
 * Por qué el select de sucursal está bloqueado. Sin empresa confirmada la lista
 * no se pide, así que primero se explica la empresa (los textos de `CompanyGate`
 * y del guardado bloqueado); con empresa, la carga de la lista.
 */
function BranchStatus({
  sessionCompany,
  hasLoadedBranches,
  isErrorBranches,
  onRetryBranches,
}: {
  sessionCompany: SessionCompany;
  hasLoadedBranches: boolean;
  isErrorBranches: boolean;
  onRetryBranches: () => void;
}) {
  if (sessionCompany.status === "none") {
    return (
      <p id={BRANCH_STATUS_ID} role="status" className="mt-1 ml-1 text-xs text-amber-700 dark:text-amber-400">
        {SIN_EMPRESA_BLOCK_MESSAGE}
      </p>
    );
  }
  if (sessionCompany.status === "unknown") {
    return (
      <BranchStatusError
        message="No se pudo confirmar la empresa de tu usuario."
        onRetry={sessionCompany.retry}
      />
    );
  }
  if (sessionCompany.status === "session-error") {
    return <BranchStatusError message="No se pudo cargar tu sesión." onRetry={sessionCompany.retry} />;
  }
  if (isErrorBranches) {
    return <BranchStatusError message="No se pudieron cargar las sucursales." onRetry={onRetryBranches} />;
  }
  if (hasLoadedBranches) return null;
  return (
    <p id={BRANCH_STATUS_ID} role="status" className="mt-1 ml-1 text-xs text-slate-500 dark:text-slate-400">
      Cargando sucursales...
    </p>
  );
}

interface WarehouseFormProps {
  onSuccess: () => void;
  warehouseToEdit?: Warehouse | null;
}

export default function WarehouseForm({ onSuccess, warehouseToEdit }: WarehouseFormProps) {
  const {
    form,
    isEditing,
    isPending,
    branches,
    hasLoadedBranches,
    isErrorBranches,
    refetchBranches,
    sessionCompany,
    originalBranchId,
    getError,
    clearFieldErrors,
    validateField,
    handleReset,
    handleFormSubmit,
  } = useWarehouseForm({
    onSuccess,
    warehouseToEdit,
  });

  return (
    <form onSubmit={handleFormSubmit} className="w-full">
      <fieldset disabled={isPending} className="group-disabled:opacity-50">
        <section className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-white/5 shadow-sm dark:shadow-none overflow-hidden hover:shadow-lg transition-shadow duration-300 mb-8">
          <div className="px-8 py-5 border-b border-slate-100 dark:border-white/5 flex items-center gap-3 bg-slate-50/50 dark:bg-white/2">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm">
              <BuildingIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-slate-900 dark:text-white text-lg">
                Información General
              </h3>
              <p className="text-xs text-slate-500">Datos base del almacén</p>
            </div>
          </div>

          <div className="p-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="group/field md:col-span-2">
                <form.Field name="nombre">
                  {(field) => (
                    <FormInput
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("nombre");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("nombre", field.state.value);
                      }}
                      label="Nombre"
                      placeholder="Ej. Almacén Central"
                      forceUppercase
                      className="text-2xl font-bold"
                      variant="ghost"
                      error={getError("nombre")}
                    />
                  )}
                </form.Field>
              </div>

              <div className="group/field">
                <form.Field name="codigo">
                  {(field) => (
                    <FormInput
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearFieldErrors("codigo");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("codigo", field.state.value);
                      }}
                      label="Código"
                      placeholder="ALM-001 o texto"
                      forceUppercase
                      error={getError("codigo")}
                    />
                  )}
                </form.Field>
              </div>
            </div>
          </div>
        </section>

        <section className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-white/5 shadow-sm dark:shadow-none overflow-hidden hover:shadow-lg transition-shadow duration-300 mb-8">
          <div className="px-8 py-5 border-b border-slate-100 dark:border-white/5 flex items-center gap-3 bg-slate-50/50 dark:bg-white/2">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm">
              <MapPinIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-slate-900 dark:text-white text-lg">
                Sucursal
              </h3>
              <p className="text-xs text-slate-500">Asignación de sucursal del almacén</p>
            </div>
          </div>

          <div className="p-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <form.Field name="sucursal">
                {(field) => (
                  <div>
                    <FormSelect
                      name={field.name}
                      value={String(field.state.value)}
                      // Sin la lista no se puede elegir otra; el resto del
                      // formulario sigue editable y se puede guardar.
                      disabled={!hasLoadedBranches}
                      aria-describedby={hasLoadedBranches ? undefined : BRANCH_STATUS_ID}
                      onChange={(event) => {
                        field.handleChange(Number(event.target.value));
                        clearFieldErrors("sucursal");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("sucursal", field.state.value);
                      }}
                      label="Sucursal"
                      error={getError("sucursal")}
                    >
                      <option value={NO_BRANCH} disabled>
                        {hasLoadedBranches ? "Seleccionar..." : "Sin sucursal elegida"}
                      </option>
                      {branchSelectOptions(branches, hasLoadedBranches, [
                        originalBranchId,
                        field.state.value,
                      ]).map((option) => (
                        <option
                          key={option.value}
                          value={option.value}
                          className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                        >
                          {option.label}
                        </option>
                      ))}
                    </FormSelect>
                    <BranchStatus
                      sessionCompany={sessionCompany}
                      hasLoadedBranches={hasLoadedBranches}
                      isErrorBranches={isErrorBranches}
                      onRetryBranches={() => void refetchBranches()}
                    />
                  </div>
                )}
              </form.Field>
            </div>
          </div>
        </section>

        <div className="flex justify-end gap-3 pb-8">
          <FormCancelButton onClick={handleReset} disabled={isPending} />
          <FormSubmitButton isPending={isPending} loadingLabel={isEditing ? "Actualizando..." : "Guardando..."}>
            {isEditing ? "Actualizar Almacén" : "Registrar Almacén"}
          </FormSubmitButton>
        </div>
      </fieldset>
    </form>
  );
}
