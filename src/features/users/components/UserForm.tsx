"use client";

import { useId, useRef } from "react";
import { flushSync } from "react-dom";
import MissingPrerequisites from "../../products/components/MissingPrerequisites";
import { Button } from "../../../components/Button";
import { FormInput } from "../../../components/FormInput";
import { FormSelect } from "../../../components/FormSelect";
import { FormCancelButton, FormSubmitButton } from "../../../components/FormButtons";
import { Loader } from "../../../components/Loader";
import { EyeIcon, EyeOffIcon, UserIcon, MapPinIcon } from "../../../components/Icons";
import { User } from "../interfaces/user.interface";
import { useUserForm } from "../hooks/useUserForm";

interface UserFormProps {
  onSuccess: () => void;
  defaultValues?: User;
}

export default function UserForm({ onSuccess, defaultValues }: UserFormProps) {
  const {
    form,
    formKey,
    isEditing,
    isPasswordRequested,
    startPasswordChange,
    cancelPasswordChange,
    isPasswordVisible,
    togglePasswordVisibility,
    isPending,
    isLoadingData,
    branches,
    activeRoles,
    missingItems,
    getError,
    clearFieldErrors,
    validateField,
    toggleArrayValue,
    isArrayValueChecked,
    handleDefaultBranchChange,
    handleReset,
    handleFormSubmit,
  } = useUserForm({
    onSuccess,
    userToEdit: defaultValues,
  });

  const passwordHelpId = useId();
  const passwordErrorId = useId();
  const passwordRef = useRef<HTMLInputElement>(null);
  const changePasswordRef = useRef<HTMLButtonElement>(null);

  // El botón vuelve a montarse al cancelar: `flushSync` para poder enfocarlo ya.
  const handleCancelPasswordChange = () => {
    flushSync(cancelPasswordChange);
    changePasswordRef.current?.focus();
  };

  // Al cambiar el `type`, Chromium manda el cursor al inicio cuando termina el
  // clic: se regresa a su lugar en el siguiente cuadro.
  const handleTogglePassword = () => {
    const input = passwordRef.current;
    const start = input?.selectionStart ?? null;
    const end = input?.selectionEnd ?? null;
    togglePasswordVisibility();
    requestAnimationFrame(() => input?.setSelectionRange(start, end));
  };

  if (isLoadingData) {
    return (
      <div className="py-10">
        <Loader title="Cargando formulario" message="Preparando sucursales y roles..." />
      </div>
    );
  }

  if (missingItems.length > 0) {
    return <MissingPrerequisites items={missingItems} />;
  }

  return (
    <form key={formKey} onSubmit={handleFormSubmit}>
      <fieldset disabled={isPending} className={`space-y-8 transition-opacity duration-200 ${isPending ? "opacity-60" : ""}`}>
        <section className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-white/5 shadow-sm dark:shadow-none overflow-hidden hover:shadow-lg transition-shadow duration-300">
          <div className="px-8 py-5 border-b border-slate-100 dark:border-white/5 flex items-center gap-3 bg-slate-50/50 dark:bg-white/2">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm">
              <UserIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-slate-900 dark:text-white text-lg">
                Información Personal
              </h3>
              <p className="text-xs text-slate-500">Datos básicos del usuario</p>
            </div>
          </div>
          <div className="p-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <form.Field name="username">
                {(field) => (
                  <FormInput
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("username");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("username", field.state.value);
                    }}
                    label="Nombre de Usuario"
                    placeholder="usuario123"
                    className="text-2xl font-bold"
                    variant="ghost"
                    error={getError("username")}
                  />
                )}
              </form.Field>

              <form.Field name="email">
                {(field) => (
                  <FormInput
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("email");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("email", field.state.value);
                    }}
                    label="Email"
                    type="email"
                    placeholder="usuario@empresa.com"
                    error={getError("email")}
                  />
                )}
              </form.Field>

              <form.Field name="first_name">
                {(field) => (
                  <FormInput
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("first_name");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("first_name", field.state.value);
                    }}
                    label="Nombre"
                    placeholder="Juan"
                    forceUppercase
                    error={getError("first_name")}
                  />
                )}
              </form.Field>

              <form.Field name="last_name">
                {(field) => (
                  <FormInput
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("last_name");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("last_name", field.state.value);
                    }}
                    label="Apellido"
                    placeholder="Pérez"
                    forceUppercase
                    error={getError("last_name")}
                  />
                )}
              </form.Field>

              <form.Field name="password">
                {(field) =>
                  isPasswordRequested ? (
                    <div className="flex flex-col items-start gap-3 sm:flex-row">
                      <div className="w-full min-w-0">
                        <FormInput
                          ref={passwordRef}
                          name={field.name}
                          value={field.state.value}
                          onChange={(event) => {
                            field.handleChange(event.target.value);
                            clearFieldErrors("password");
                          }}
                          onBlur={() => {
                            field.handleBlur();
                            validateField("password", field.state.value);
                          }}
                          label={isEditing ? "Nueva contraseña" : "Contraseña"}
                          type={isPasswordVisible ? "text" : "password"}
                          // Visible es texto normal: sin autocorrección (Safari en iOS la cambiaría
                          // al teclear) ni revisión ortográfica, que
                          // puede mandar lo escrito a un tercero.
                          spellCheck={false}
                          autoCapitalize="none"
                          autoCorrect="off"
                          // Edge pinta su propio ojo en los campos de contraseña.
                          className="[&::-ms-reveal]:hidden"
                          trailing={
                            <button
                              type="button"
                              aria-label={isPasswordVisible ? "Ocultar contraseña" : "Mostrar contraseña"}
                              disabled={isPending}
                              // El foco se queda en el campo: sin salir no aparece su error.
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={handleTogglePassword}
                              className="rounded-lg p-1.5 cursor-pointer text-slate-500 dark:text-slate-300 hover:text-slate-700 dark:hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {isPasswordVisible ? (
                                <EyeOffIcon className="w-4 h-4" aria-hidden="true" />
                              ) : (
                                <EyeIcon className="w-4 h-4" aria-hidden="true" />
                              )}
                            </button>
                          }
                          // `off` se ignora en contraseñas: el navegador ponía la de
                          // quien edita (EC-1171).
                          autoComplete="new-password"
                          // Al editar solo se monta al pulsar «Cambiar contraseña».
                          autoFocus={isEditing}
                          placeholder="********"
                          error={getError("password")}
                          errorId={passwordErrorId}
                          aria-invalid={getError("password") ? true : undefined}
                          aria-describedby={
                            [isEditing && passwordHelpId, getError("password") && passwordErrorId]
                              .filter(Boolean)
                              .join(" ") || undefined
                          }
                        />
                        {isEditing && (
                          <p
                            id={passwordHelpId}
                            className="mt-1 ml-1 text-xs text-slate-500 dark:text-slate-400"
                          >
                            Reemplazará la contraseña actual del usuario.
                          </p>
                        )}
                      </div>
                      {isEditing && (
                        <Button
                          className="sm:mt-6"
                          aria-label="Cancelar cambio de contraseña"
                          disabled={isPending}
                          // Sin sacar el foco del campo: su error, al aparecer,
                          // movería el botón antes de completar el clic.
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={handleCancelPasswordChange}
                        >
                          Cancelar
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div>
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider ml-1 mb-1 block">
                        Contraseña
                      </span>
                      <Button ref={changePasswordRef} disabled={isPending} onClick={startPasswordChange}>
                        Cambiar contraseña
                      </Button>
                    </div>
                  )
                }
              </form.Field>
            </div>
          </div>
        </section>

        <section className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-white/5 shadow-sm dark:shadow-none overflow-hidden hover:shadow-lg transition-shadow duration-300">
          <div className="px-8 py-5 border-b border-slate-100 dark:border-white/5 flex items-center gap-3 bg-slate-50/50 dark:bg-white/2">
            <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/10 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm">
              <MapPinIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-semibold text-slate-900 dark:text-white text-lg">
                Sucursales
              </h3>
              <p className="text-xs text-slate-500">Asignación y permisos de acceso</p>
            </div>
          </div>

          <div className="p-8 space-y-6">
            <form.Field name="sucursal_default">
              {(field) => (
                <FormSelect
                  name={field.name}
                  value={String(field.state.value)}
                  onChange={(event) => {
                    handleDefaultBranchChange(Number(event.target.value));
                  }}
                  onBlur={() => {
                    field.handleBlur();
                    validateField("sucursal_default", field.state.value);
                  }}
                  label="Sucursal Principal"
                  error={getError("sucursal_default")}
                >
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id} className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white">
                      {branch.nombre}
                    </option>
                  ))}
                </FormSelect>
              )}
            </form.Field>

            <div className="space-y-3">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider ml-1 block">
                Roles
              </label>
              <form.Field name="roles">
                {(field) => (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {activeRoles.map((role) => (
                      <label
                        key={role.id}
                        className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-white/10 hover:border-sky-500 dark:hover:border-sky-500 cursor-pointer transition-colors bg-slate-50/50 dark:bg-white/5"
                      >
                        <input
                          type="checkbox"
                          value={role.id}
                          checked={isArrayValueChecked(field.state.value, role.id)}
                          onChange={(event) => {
                            const next = toggleArrayValue(field.state.value, role.id, event.target.checked);
                            field.handleChange(next);
                            clearFieldErrors("roles");
                            validateField("roles", next);
                          }}
                          className="w-4 h-4 text-sky-600 rounded border-slate-300 focus:ring-sky-500"
                        />
                        <div className="space-y-0.5">
                          <span className="text-sm text-slate-700 dark:text-slate-300">
                            {role.nombre}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </form.Field>
              {getError("roles") && (
                <p className="text-xs text-red-600 mt-1">{getError("roles")?.message}</p>
              )}
            </div>

            <div className="space-y-3">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider ml-1 block">
                Acceso a Sucursales
              </label>
              <form.Field name="sucursales">
                {(field) => (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {branches.map((branch) => (
                      <label
                        key={branch.id}
                        className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-white/10 hover:border-sky-500 dark:hover:border-sky-500 cursor-pointer transition-colors bg-slate-50/50 dark:bg-white/5"
                      >
                        <input
                          type="checkbox"
                          value={branch.id}
                          checked={isArrayValueChecked(field.state.value, branch.id)}
                          onChange={(event) => {
                            const next = toggleArrayValue(field.state.value, branch.id, event.target.checked);
                            field.handleChange(next);
                            clearFieldErrors("sucursales");
                            validateField("sucursales", next);
                          }}
                          className="w-4 h-4 text-sky-600 rounded border-slate-300 focus:ring-sky-500"
                        />
                        <span className="text-sm text-slate-700 dark:text-slate-300">
                          {branch.nombre}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </form.Field>
              {getError("sucursales") && (
                <p className="text-xs text-red-600 mt-1">{getError("sucursales")?.message}</p>
              )}
            </div>
          </div>
        </section>

        <div className="flex justify-end gap-3 pt-4">
          <FormCancelButton onClick={handleReset} disabled={isPending} />
          <FormSubmitButton
            isPending={isPending}
            loadingLabel={isEditing ? "Actualizando..." : "Registrando..."}
          >
            {isEditing ? "Actualizar Usuario" : "Registrar Usuario"}
          </FormSubmitButton>
        </div>
      </fieldset>
    </form>
  );
}
