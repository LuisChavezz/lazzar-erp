"use client";

import { useMemo, useState } from "react";
import { Button } from "../../../components/Button";
import { FormInput } from "../../../components/FormInput";
import { FormToggle } from "../../../components/FormToggle";
import { ItemPickerButton } from "../../../components/ItemPickerButton";
import { MoneyInput } from "../../../components/MoneyInput";
import { FormSelect } from "../../../components/FormSelect";
import { FormCancelButton, FormSubmitButton } from "../../../components/FormButtons";
import { Loader } from "../../../components/Loader";
import { FormSection } from "../../../components/FormSection";
import { COMPACT_FIELD_CLS, READ_ONLY_INPUT_CLS } from "../../../constants/formStyles";
import { Supplier } from "../interfaces/supplier.interface";
import {
  INTERNATIONAL_GOODS,
  INTERNATIONAL_GOOD_LABELS,
  SUPPLIER_TYPES,
  SUPPLIER_TYPE_CONFIG,
} from "../constants/supplierTypes";
import { useSupplierForm } from "../hooks/useSupplierForm";
import { rfcOnInternationalChange } from "../utils/supplierFormValues";
import { SupplierCountryDialog } from "./SupplierCountryDialog";
import { useVerifyRfc } from "../../customers/hooks/useVerifyRfc";
import {
  RFC_ACCEPTED_WITHOUT_FORMAT_MESSAGE,
  RFC_INVALID_MESSAGE,
  RFC_VERIFIED_MESSAGE,
  RFC_VERIFY_FAILED_MESSAGE,
} from "../../customers/constants/rfcVerification";

interface SupplierFormProps {
  onSuccess: () => void;
  supplierToEdit?: Supplier | null;
}

const RFC_MIN_LENGTH = 12;

type RfcValidationTone = "success" | "error";

const normalizeRfc = (value: string) => value.trim().toUpperCase();

// Al editar, el RFC guardado cuenta como verificado para poder guardar sin
// volver a verificarlo, pero nadie lo revisó al abrir: el aviso es neutro y no
// afirma que pase la regla actual del backend.
const STORED_RFC_MESSAGE = "RFC guardado";

export default function SupplierForm({ onSuccess, supplierToEdit }: SupplierFormProps) {
  const isEditMode = Boolean(supplierToEdit?.id);
  const [isRfcVerified, setIsRfcVerified] = useState(isEditMode);
  const [verifiedRfc, setVerifiedRfc] = useState<string | null>(
    isEditMode && supplierToEdit?.rfc ? normalizeRfc(supplierToEdit.rfc) : null
  );
  const [rfcValidationMessage, setRfcValidationMessage] = useState<string | null>(
    isEditMode ? STORED_RFC_MESSAGE : null
  );
  const [rfcValidationTone, setRfcValidationTone] = useState<RfcValidationTone | null>(null);
  const { verifyRfcAsync, isVerifyingRfc, resetVerifyRfc } = useVerifyRfc();
  const [isCountryDialogOpen, setIsCountryDialogOpen] = useState(false);

  const {
    form,
    formRef,
    formKey,
    isEditing,
    getError,
    clearFieldErrors,
    validateField,
    isPending,
    handleFormSubmit,
    handleReset,
    isLoadingCatalogs,
    // Catálogos dinámicos desde API
    regimenesFiscales,
    formasPago,
    metodosPago,
    availableCurrencies,
  } = useSupplierForm({ onSuccess, supplierToEdit, isRfcVerified });

  const rfcFeedbackClassName = useMemo(() => {
    if (rfcValidationTone === "success") {
      return "text-emerald-700 dark:text-emerald-300";
    }
    if (rfcValidationTone === "error") {
      return "text-rose-700 dark:text-rose-300";
    }
    return "text-slate-500 dark:text-slate-400";
  }, [rfcValidationTone]);

  const handleVerifyRfc = async (rfcToVerify: string) => {
    const showVerifyFailed = (message: string) => {
      setIsRfcVerified(false);
      setVerifiedRfc(null);
      setRfcValidationTone("error");
      setRfcValidationMessage(message);
    };
    // Si el RFC cambió mientras se verificaba, el resultado (éxito o fallo) ya
    // no le aplica: no se muestra nada bajo el RFC nuevo.
    const rfcChangedMeanwhile = () => normalizeRfc(form.state.values.rfc ?? "") !== rfcToVerify;

    try {
      // Sin `cliente`: aplica la regla de la empresa del usuario, la misma a la
      // que el backend asigna el proveedor y la única desde la que lo edita.
      // `cliente` es un id de cliente; nunca se le pasa el de un proveedor.
      const result = await verifyRfcAsync({ rfc: rfcToVerify });

      if (rfcChangedMeanwhile()) {
        return;
      }

      if (!result.valido) {
        showVerifyFailed(result.error || RFC_INVALID_MESSAGE);
        return;
      }

      setIsRfcVerified(true);
      setVerifiedRfc(rfcToVerify);
      setRfcValidationTone("success");
      setRfcValidationMessage(
        result.formato_verificado ? RFC_VERIFIED_MESSAGE : RFC_ACCEPTED_WITHOUT_FORMAT_MESSAGE
      );
      clearFieldErrors("rfc");
    } catch {
      if (rfcChangedMeanwhile()) {
        return;
      }
      showVerifyFailed(RFC_VERIFY_FAILED_MESSAGE);
    }
  };

  /** El RFC queda sin verificar y editable, sin mensaje. */
  const clearRfcVerification = () => {
    setIsRfcVerified(false);
    setVerifiedRfc(null);
    setRfcValidationTone(null);
    setRfcValidationMessage(null);
    resetVerifyRfc();
    clearFieldErrors("rfc");
  };

  // Lo capturado de "Internacional" se conserva hasta guardar
  // (`toSupplierWriteFields` lo descarta): volver a marcarlo lo recupera. Solo
  // el RFC genérico va y viene con la casilla, y al proponerlo se verifica como
  // cualquier otro: aquí nunca se da por verificado.
  const handleInternationalChange = (isInternational: boolean) => {
    form.setFieldValue("es_internacional", isInternational);
    clearFieldErrors("es_internacional");
    clearFieldErrors("pais");
    const nextRfc = rfcOnInternationalChange(form.state.values.rfc, isInternational);
    if (nextRfc === null) return;
    form.setFieldValue("rfc", nextRfc);
    clearRfcVerification();
    if (nextRfc !== "") void handleVerifyRfc(nextRfc);
  };

  // Función para resetear el estado de validación del RFC al cancelar o resetear el formulario
  const handleResetRfcValidation = () => {
    if (isEditMode && supplierToEdit) {
      // En edición, restaura el RFC original del proveedor.
      setIsRfcVerified(true);
      setVerifiedRfc(normalizeRfc(supplierToEdit.rfc));
      setRfcValidationMessage(STORED_RFC_MESSAGE);
      setRfcValidationTone(null);
    } else {
      setIsRfcVerified(false);
      setVerifiedRfc(null);
      setRfcValidationMessage(null);
      setRfcValidationTone(null);
    }
    resetVerifyRfc();
  };

  // Si los catálogos aún están cargando, mostramos un loader en lugar del formulario
  if (isLoadingCatalogs) {
    return (
      <div className="w-full pt-2">
        <Loader
          title="Cargando catálogos SAT"
          message="Obteniendo regímenes fiscales, formas de pago y monedas..."
        />
      </div>
    );
  }

  return (
    <>
    <form ref={formRef} key={formKey} onSubmit={handleFormSubmit} className="w-full">
      <fieldset disabled={isPending} className="space-y-5 disabled:opacity-60 transition-opacity">
        <FormSection title="Datos generales" description="Identificación y RFC">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
            <div className="md:col-span-2">
              <form.Field name="nombre">
                {(field) => (
                  <FormInput
                    label="Nombre del Proveedor"
                    placeholder="Nombre comercial del proveedor"
                    forceUppercase
                    className={COMPACT_FIELD_CLS}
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
                    error={getError("nombre")}
                  />
                )}
              </form.Field></div>
            {/* El backend genera el código (consecutivo por empresa) y no deja
                editarlo. Solo lectura y sin `name`: no entra en el formulario
                ni en el scroll a errores. */}
            <div>
              <FormInput
                id="proveedor-codigo"
                label="Código"
                value={supplierToEdit?.codigo ?? ""}
                placeholder="Se asigna al guardar"
                readOnly
                tabIndex={-1}
                className={`${COMPACT_FIELD_CLS} ${READ_ONLY_INPUT_CLS}`}
              />
            </div>
            <div className="md:col-span-2">
              <form.Field name="razon_social">
                {(field) => (
                  <FormInput
                    label="Razón Social"
                    className={COMPACT_FIELD_CLS}
                    placeholder="Razón social oficial"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("razon_social");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("razon_social", field.state.value);
                    }}
                    error={getError("razon_social")}
                  />
                )}
              </form.Field></div>
            <div>
              <form.Field name="rfc">
                {(field) => {
                  const normalizedFieldRfc = normalizeRfc(field.state.value ?? "");
                  const canVerifyRfc =
                    normalizedFieldRfc.length >= RFC_MIN_LENGTH && !isRfcVerified && !isPending;

                  return (
                    <div className="space-y-1.5">
                      <FormInput
                        label="RFC"
                        className={COMPACT_FIELD_CLS}
                        placeholder="XXXX000000XXX"
                        forceUppercase
                        name={field.name}
                        value={field.state.value}
                        disabled={isRfcVerified}
                        onChange={(event) => {
                          const nextRfc = normalizeRfc(event.target.value);
                          field.handleChange(nextRfc);
                          clearFieldErrors("rfc");
                          resetVerifyRfc();
                          setRfcValidationMessage(null);
                          setRfcValidationTone(null);
                          if (verifiedRfc && nextRfc !== verifiedRfc) {
                            setVerifiedRfc(null);
                            setIsRfcVerified(false);
                          }
                          if (!verifiedRfc) {
                            setIsRfcVerified(false);
                          }
                        }}
                        onBlur={() => {
                          field.handleBlur();
                          validateField("rfc", field.state.value);
                        }}
                        error={getError("rfc")}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        {canVerifyRfc ? (
                          <Button
                            variant="secondary"
                            disabled={isVerifyingRfc}
                            onClick={async () => {
                              const rfcToVerify = normalizeRfc(field.state.value ?? "");
                              if (rfcToVerify.length < RFC_MIN_LENGTH) {
                                return;
                              }

                              await handleVerifyRfc(rfcToVerify);
                            }}
                          >
                            {isVerifyingRfc ? "Verificando RFC..." : "Verificar RFC"}
                          </Button>
                        ) : null}
                        {isRfcVerified ? (
                          <Button
                            variant="secondary"
                            onClick={clearRfcVerification}
                          >
                            Cambiar RFC
                          </Button>
                        ) : null}
                      </div>
                      {rfcValidationMessage ? (
                        <p className={`text-xs font-medium ${rfcFeedbackClassName}`}>
                          {rfcValidationMessage}
                        </p>
                      ) : null}
                    </div>
                  );
                }}
              </form.Field></div>
          </div>
        </FormSection>
        <FormSection title="Clasificación" description="Uno o varios tipos">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-3">
            {SUPPLIER_TYPES.map((type) => (
              <form.Field key={type} name={type}>
                {(field) => (
                  <FormToggle
                    description={SUPPLIER_TYPE_CONFIG[type].label}
                    name={field.name}
                    checked={field.state.value}
                    onChange={(event) => {
                      if (type === "es_internacional") {
                        handleInternationalChange(event.target.checked);
                        return;
                      }
                      field.handleChange(event.target.checked);
                      clearFieldErrors(type);
                    }}
                    error={getError(type)}
                  />
                )}
              </form.Field>
            ))}
          </div>
          <form.Subscribe selector={(state) => state.values.es_internacional}>
            {(isInternational) =>
              isInternational ? (
                <div className="space-y-3 rounded-xl border border-slate-200 dark:border-white/10 p-4">
                  <div role="group" aria-labelledby="proveedor-internacional-compra" className="space-y-2">
                    <p
                      id="proveedor-internacional-compra"
                      className="text-sm font-medium text-slate-700 dark:text-slate-200"
                    >
                      ¿Qué se le compra? Elige al menos una opción.
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
                      {INTERNATIONAL_GOODS.map((good) => (
                        <form.Field key={good} name={good}>
                          {(field) => (
                            <FormToggle
                              description={INTERNATIONAL_GOOD_LABELS[good]}
                              name={field.name}
                              checked={field.state.value}
                              onChange={(event) => {
                                field.handleChange(event.target.checked);
                                clearFieldErrors(good);
                                clearFieldErrors("es_internacional");
                              }}
                              error={getError(good)}
                            />
                          )}
                        </form.Field>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
                    <form.Field name="pais">
                      {(field) => (
                        <div data-field="pais">
                          <ItemPickerButton
                            label="País"
                            placeholder="Seleccionar país..."
                            selectedLabel={field.state.value || null}
                            onClick={() => setIsCountryDialogOpen(true)}
                            error={getError("pais")}
                          />
                        </div>
                      )}
                    </form.Field>
                    <form.Field name="tax_id">
                      {(field) => (
                        <FormInput
                          label="Tax ID (opcional)"
                          placeholder="Identificación fiscal en su país"
                          maxLength={40}
                          name={field.name}
                          value={field.state.value}
                          onChange={(event) => {
                            field.handleChange(event.target.value);
                            clearFieldErrors("tax_id");
                          }}
                          onBlur={() => {
                            field.handleBlur();
                            validateField("tax_id", field.state.value);
                          }}
                          error={getError("tax_id")}
                        />
                      )}
                    </form.Field>
                  </div>
                </div>
              ) : null
            }
          </form.Subscribe>
        </FormSection>
        <FormSection title="Contacto" description="Con quién y por dónde comunicarse">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
            <div>
              <form.Field name="contacto_principal">
                {(field) => (
                  <FormInput
                    label="Contacto Principal (opcional)"
                    className={COMPACT_FIELD_CLS}
                    placeholder="Nombre del contacto"
                    forceUppercase
                    name={field.name}
                    value={field.state.value ?? ""}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("contacto_principal");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("contacto_principal", field.state.value);
                    }}
                    error={getError("contacto_principal")}
                  />
                )}
              </form.Field></div>
            <div>
              <form.Field name="email">
                {(field) => (
                  <FormInput
                    label="Email (opcional)"
                    className={COMPACT_FIELD_CLS}
                    type="email"
                    placeholder="proveedor@empresa.com"
                    name={field.name}
                    value={field.state.value ?? ""}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("email");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("email", field.state.value);
                    }}
                    error={getError("email")}
                  />
                )}
              </form.Field></div>
            <div>
              <form.Field name="telefono">
                {(field) => (
                  <FormInput
                    label="Teléfono (opcional)"
                    className={COMPACT_FIELD_CLS}
                    type="tel"
                    placeholder="(555) 000-0000"
                    name={field.name}
                    value={field.state.value ?? ""}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("telefono");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("telefono", field.state.value);
                    }}
                    error={getError("telefono")}
                  />
                )}
              </form.Field></div>
          </div>
        </FormSection>
        <FormSection title="Crédito" description="Condiciones comerciales">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
            <div>
              <form.Field name="dias_credito">
                {(field) => (
                  <FormInput
                    label="Días de Crédito"
                    className={COMPACT_FIELD_CLS}
                    type="number"
                    placeholder="0"
                    name={field.name}
                    value={field.state.value === 0 ? "" : field.state.value}
                    onChange={(event) => {
                      const value = event.target.value;
                      field.handleChange(value === "" ? 0 : Number(value));
                      clearFieldErrors("dias_credito");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("dias_credito", field.state.value);
                    }}
                    error={getError("dias_credito")}
                  />
                )}
              </form.Field></div>
            <div>
              <form.Field name="limite_credito">
                {(field) => (
                  <MoneyInput
                    label="Límite de Crédito"
                    className={COMPACT_FIELD_CLS}
                    placeholder="150,000.00"
                    name={field.name}
                    value={field.state.value}
                    onValueChange={(raw) => {
                      field.handleChange(raw);
                      clearFieldErrors("limite_credito");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("limite_credito", field.state.value);
                    }}
                    error={getError("limite_credito")}
                  />
                )}
              </form.Field></div>
            <div>
              <form.Field name="moneda">
                {(field) => (
                  <FormSelect
                    label="Moneda"
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      const nextValue = Number(event.target.value);
                      field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                      clearFieldErrors("moneda");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("moneda", field.state.value);
                    }}
                    error={getError("moneda")}
                  >
                    {/* `value="0"` como los selects SAT: el estado "sin moneda"
                        es `0`, y con `""` React no encontraría la opción y
                        mostraría la primera moneda aunque no se hubiera
                        elegido ninguna. */}
                    <option value="0" disabled className="bg-white dark:bg-zinc-900 text-slate-500">
                      {isLoadingCatalogs ? "Cargando..." : "Seleccionar..."}
                    </option>
                    {availableCurrencies.map((currency) => (
                      <option
                        key={currency.id}
                        value={currency.id}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {currency.codigo_iso} — {currency.nombre}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field></div>
          </div>
        </FormSection>
        <FormSection title="Datos fiscales" description="SAT / CFDI">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
            <div className="md:col-span-2">
              <form.Field name="sat_regimen_fiscal">
                {(field) => (
                  <FormSelect
                    label="Régimen Fiscal"
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      const nextValue = Number(event.target.value);
                      field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                      clearFieldErrors("sat_regimen_fiscal");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("sat_regimen_fiscal", field.state.value);
                    }}
                    error={getError("sat_regimen_fiscal")}
                  >
                    <option value="0" disabled className="bg-white dark:bg-zinc-900 text-slate-500">
                      {isLoadingCatalogs ? "Cargando..." : "Seleccionar..."}
                    </option>
                    {regimenesFiscales.map((regimen) => (
                      <option
                        key={regimen.id_sat_regimen_fiscal}
                        value={regimen.id_sat_regimen_fiscal}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {regimen.codigo} — {regimen.descripcion}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field></div>
            <div>
              <form.Field name="sat_forma_pago">
                {(field) => (
                  <FormSelect
                    label="Forma de Pago"
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      const nextValue = Number(event.target.value);
                      field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                      clearFieldErrors("sat_forma_pago");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("sat_forma_pago", field.state.value);
                    }}
                    error={getError("sat_forma_pago")}
                  >
                    <option value="0" disabled className="bg-white dark:bg-zinc-900 text-slate-500">
                      {isLoadingCatalogs ? "Cargando..." : "Seleccionar..."}
                    </option>
                    {formasPago.map((fp) => (
                      <option
                        key={fp.id_sat_forma_pago}
                        value={fp.id_sat_forma_pago}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {fp.codigo} — {fp.descripcion}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field></div>
            <div>
              <form.Field name="sat_metodo_pago">
                {(field) => (
                  <FormSelect
                    label="Método de Pago"
                    className={COMPACT_FIELD_CLS}
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      const nextValue = Number(event.target.value);
                      field.handleChange(Number.isNaN(nextValue) ? 0 : nextValue);
                      clearFieldErrors("sat_metodo_pago");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("sat_metodo_pago", field.state.value);
                    }}
                    error={getError("sat_metodo_pago")}
                  >
                    <option value="0" disabled className="bg-white dark:bg-zinc-900 text-slate-500">
                      {isLoadingCatalogs ? "Cargando..." : "Seleccionar..."}
                    </option>
                    {metodosPago.map((mp) => (
                      <option
                        key={mp.id_sat_metodo_pago}
                        value={mp.id_sat_metodo_pago}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {mp.codigo} — {mp.descripcion}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field></div>
          </div>
        </FormSection>

        {/* ─── Botones de Acción ─── */}
        <div className="flex justify-end gap-3 pt-1">
          <FormCancelButton
            onClick={() => {
              handleReset();
              handleResetRfcValidation();
            }}
            disabled={isPending}
          />
          <FormSubmitButton isPending={isPending} loadingLabel="Guardando...">
            {isEditing ? "Actualizar Proveedor" : "Guardar Proveedor"}
          </FormSubmitButton>
        </div>
      </fieldset>
    </form>

    {/* Fuera del `<form>`: el diálogo es un portal y no debe heredar su submit. */}
    <form.Subscribe selector={(state) => state.values.pais}>
      {(pais) => (
        <SupplierCountryDialog
          open={isCountryDialogOpen}
          onOpenChange={setIsCountryDialogOpen}
          selected={pais}
          onSelect={(country) => {
            form.setFieldValue("pais", country);
            clearFieldErrors("pais");
          }}
        />
      )}
    </form.Subscribe>
    </>
  );
}
