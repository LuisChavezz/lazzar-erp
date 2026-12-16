"use client";

import { useMemo, useState } from "react";
import { useStore } from "@tanstack/react-form";
import { Button } from "@/src/components/Button";
import { FormInput } from "@/src/components/FormInput";
import { MoneyInput } from "@/src/components/MoneyInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormCancelButton, FormSubmitButton } from "@/src/components/FormButtons";
import { FormErrorBanner } from "@/src/components/FormErrorBanner";
import { FormSection } from "@/src/components/FormSection";
import { ExclamationTriangleIcon } from "@/src/components/Icons";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import { Loader } from "@/src/components/Loader";
import { getCodigoPostalInputProps } from "@/src/utils/codigoPostal";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import { Customer } from "../interfaces/customer.interface";
import { useCustomerForm } from "../hooks/useCustomerForm";
import { normalizeRfc } from "../utils/customerWritePayload";
import { useVerifyRfc } from "../hooks/useVerifyRfc";
import { useCustomerCsfImport } from "../hooks/useCustomerCsfImport";
import { CustomerCsfPanel } from "./CustomerCsfPanel";
import { CsfRegimenHint } from "./CsfRegimenHint";
import { getFacturamaFormWarning } from "../utils/facturamaVerification";
import { isRegimenOptionDisabled, regimenRfcMismatchReason } from "../utils/regimenAppliesToRfc";
import {
  RFC_ACCEPTED_WITHOUT_FORMAT_MESSAGE,
  RFC_INVALID_MESSAGE,
  RFC_VERIFIED_MESSAGE,
  RFC_VERIFY_FAILED_MESSAGE,
} from "../constants/rfcVerification";

interface CustomerFormProps {
  onSuccess?: () => void;
  onCreated?: (customer: Customer) => void;
  customerToEdit?: Customer | null;
  invalidateOrderOnboarding?: boolean;
  /**
   * Muestra (y envía) la sección de Crédito. Solo la activa el formulario del
   * módulo de clientes, y solo para superusuario, admin de empresa o quien
   * tiene `E-CRM-CLIENTES-CREDITO` (la regla de `tiene_permiso`; los dos
   * primeros llegan con la lista de permisos vacía): las altas rápidas
   * (cotización, accesos rápidos) no capturan condiciones de crédito.
   * Apagada, alta y edición omiten `dias_credito`/`limite_credito`.
   */
  showCreditFields?: boolean;
}

const RFC_MIN_LENGTH = 12;

/** Rejilla de cada sección: dos columnas compactas (mismo molde que EC-753). */
const SECTION_GRID_CLS = "grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3";

type RfcValidationTone = "success" | "error";

export default function CustomerForm({
  onSuccess,
  onCreated,
  customerToEdit,
  invalidateOrderOnboarding = false,
  showCreditFields = false,
}: CustomerFormProps) {
  const [isRfcVerified, setIsRfcVerified] = useState(false);
  const [verifiedRfc, setVerifiedRfc] = useState<string | null>(null);
  const [rfcValidationMessage, setRfcValidationMessage] = useState<string | null>(null);
  const [rfcValidationTone, setRfcValidationTone] = useState<RfcValidationTone | null>(null);
  const { verifyRfcAsync, isVerifyingRfc, resetVerifyRfc } = useVerifyRfc();
  // Si la empresa del alta usa Facturama, según `verificar-rfc`: sin `cliente`
  // revisa contra la empresa del usuario, la misma que el backend le asigna al
  // guardar, y en un RFC válido `formato_verificado` es exactamente "esa empresa
  // usa Facturama". No se suelta al cambiar el RFC: la empresa no depende de él.
  const [rfcCompanyUsesFacturama, setRfcCompanyUsesFacturama] = useState<boolean | null>(null);

  const handleResetRfcValidation = () => {
    setIsRfcVerified(false);
    setVerifiedRfc(null);
    setRfcValidationMessage(null);
    setRfcValidationTone(null);
    resetVerifyRfc();
  };

  // El custom hook concentra estado, validación Zod, submit y reset del formulario.
  const {
    form,
    formRef,
    formKey,
    isEditing,
    isPending,
    isSatInfoLoading,
    regimenesFiscales,
    usosCfdi,
    getRegimenRfcState,
    getError,
    formError,
    clearFieldErrors,
    clearRegimenRfcError,
    validateField,
    revalidateCodigoPostal,
    handleReset,
    handleFormSubmit,
  } = useCustomerForm({
    onSuccess,
    onCreated,
    customerToEdit,
    invalidateOrderOnboarding,
    isRfcVerified,
    // Si el guardado rechaza el RFC, se suelta el verde y se reactiva el input:
    // el error del servidor queda debajo para corregirlo.
    onServerRfcError: handleResetRfcValidation,
    includeCredit: showCreditFields,
  });

  // El RFC decide qué CP admite el input (el extranjero captura texto libre).
  const currentRfc = useStore(form.store, (state) => state.values.rfc);
  const currentCorreo = useStore(form.store, (state) => state.values.correo ?? "");
  const currentRegimen = useStore(form.store, (state) => state.values.sat_regimen_fiscal);

  // Al editar lo dice el propio cliente: `facturama_verificado` es `null` solo si
  // SU empresa no usa Facturama (una fila sin el campo no dice nada). En el alta,
  // lo que respondió `verificar-rfc`. Mientras no se sepa no se avisa.
  const companyUsesFacturama = isEditing
    ? customerToEdit?.facturama_verificado === undefined
      ? null
      : customerToEdit.facturama_verificado !== null
    : rfcCompanyUsesFacturama;
  // Solo el correo: los demás campos que Facturama exige los pide el esquema,
  // así que el formulario no deja guardar sin ellos.
  const facturamaWarning =
    companyUsesFacturama === true && !currentCorreo.trim() ? getFacturamaFormWarning(["correo"]) : null;

  // Régimen vs. tipo de persona del RFC (EC-1119): el elegido que dejó de
  // aplicar (cambió el RFC) se conserva y se avisa; no se limpia solo. El aviso
  // y la opción guardada salen de la misma regla que la validación al guardar.
  const regimenRfc = getRegimenRfcState({ rfc: currentRfc, sat_regimen_fiscal: currentRegimen });
  // Con un error en el régimen se ve el error (en rojo) y no el aviso.
  const showRegimenRfcNotice = Boolean(regimenRfc.notice) && !getError("sat_regimen_fiscal");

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
      const result = await verifyRfcAsync({
        rfc: rfcToVerify,
        // Al editar, la regla es la de la empresa de ESE cliente.
        cliente: customerToEdit?.id ? Number(customerToEdit.id) : undefined,
      });

      if (rfcChangedMeanwhile()) {
        return;
      }

      if (!result.valido) {
        showVerifyFailed(result.error || RFC_INVALID_MESSAGE);
        return;
      }

      setIsRfcVerified(true);
      setVerifiedRfc(rfcToVerify);
      setRfcCompanyUsesFacturama(result.formato_verificado);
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

  // Constancia de Situación Fiscal (EC-1113): prellena los campos fiscales.
  const csf = useCustomerCsfImport({
    mode: isEditing ? "edit" : "create",
    catalogRegimenIds: new Set(regimenesFiscales.map((item) => item.id_sat_regimen_fiscal)),
    getValues: () => form.state.values,
    applyValues: (values, changedFields) => {
      for (const field of changedFields) {
        form.setFieldValue(field, values[field] as never);
        clearFieldErrors(field);
      }
      // Un RFC nuevo (alta, o edición sin RFC) suelta la verificación anterior y se
      // verifica solo, igual que si el usuario lo hubiera tecleado y verificado.
      if (changedFields.includes("rfc")) {
        clearRegimenRfcError();
        handleResetRfcValidation();
        void handleVerifyRfc(normalizeRfc(values.rfc));
      }
      if (changedFields.includes("rfc") || changedFields.includes("codigo_postal")) {
        revalidateCodigoPostal();
      }
    },
  });

  if (isSatInfoLoading) {
    return (
      <div className="w-full pt-2">
        <Loader title="Cargando catálogos SAT" message="Obteniendo régimen fiscal y uso de CFDI..." />
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      key={formKey}
      onSubmit={handleFormSubmit}
      className="w-full"
    >
      <fieldset disabled={isPending || csf.isReading} className="space-y-5 group-disabled:opacity-50">
        <CustomerCsfPanel notice={csf.notice} isReading={csf.isReading} onFile={csf.importFile} />

        <FormSection title="Información General" description="Datos principales del cliente">
          <div className={SECTION_GRID_CLS}>
              {/* Cada form.Field conecta un input visual con el estado interno de TanStack Form. */}
              <form.Field name="razon_social">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("razon_social");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("razon_social", field.state.value);
                    }}
                    label="Razón social"
                    placeholder="Razón social"
                    forceUppercase
                    error={getError("razon_social")}
                  />
                )}
              </form.Field>
              <form.Field name="nombre">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("nombre");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("nombre", field.state.value);
                    }}
                    label="Nombre de contacto"
                    placeholder="Nombre de contacto"
                    forceUppercase
                    error={getError("nombre")}
                  />
                )}
              </form.Field>
              <form.Field name="telefono">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("telefono");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("telefono", field.state.value);
                    }}
                    type="tel"
                    label="Teléfono"
                    placeholder="Teléfono"
                    error={getError("telefono")}
                  />
                )}
              </form.Field>
              <form.Field name="correo">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("correo");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("correo", field.state.value);
                    }}
                    label="Correo"
                    placeholder="correo@empresa.com"
                    error={getError("correo")}
                  />
                )}
              </form.Field>
            </div>
        </FormSection>

        <FormSection title="Datos Fiscales" description="Información fiscal del cliente">
          <div className={SECTION_GRID_CLS}>
              <form.Field name="rfc">
                {(field) => {
                  const normalizedFieldRfc = normalizeRfc(field.state.value ?? "");
                  const canVerifyRfc =
                    normalizedFieldRfc.length >= RFC_MIN_LENGTH && !isRfcVerified && !isPending;

                  return (
                    <div className="space-y-2">
                      <FormInput
                        name={field.name}
                        className={COMPACT_FIELD_CLS}
                        value={field.state.value}
                        disabled={isRfcVerified}
                        onChange={(event) => {
                          const nextRfc = normalizeRfc(event.target.value);
                          field.handleChange(nextRfc);
                          clearFieldErrors("rfc");
                          // El error de régimen vs. RFC puede dejar de aplicar; el
                          // aviso bajo el select se recalcula con el RFC nuevo. Los
                          // demás errores del régimen (backend, Zod) se quedan.
                          clearRegimenRfcError();
                          revalidateCodigoPostal();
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
                        label="RFC"
                        placeholder="RFC"
                        forceUppercase
                        error={getError("rfc")}
                      />
                      <div className="flex items-center gap-3">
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
                            onClick={() => {
                              setIsRfcVerified(false);
                              setVerifiedRfc(null);
                              setRfcValidationTone(null);
                              setRfcValidationMessage(null);
                              resetVerifyRfc();
                              clearFieldErrors("rfc");
                            }}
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
              </form.Field>
              <form.Field name="sat_regimen_fiscal">
                {(field) => (
                  <div className="space-y-2">
                    <div>
                      <FormSelect
                        name={field.name}
                        className={COMPACT_FIELD_CLS}
                        value={String(field.state.value)}
                        onChange={(event) => {
                          field.handleChange(Number(event.target.value));
                          clearFieldErrors("sat_regimen_fiscal");
                        }}
                        onBlur={() => {
                          field.handleBlur();
                          validateField("sat_regimen_fiscal", field.state.value);
                        }}
                        label="Régimen Fiscal"
                        error={getError("sat_regimen_fiscal")}
                      >
                        <option value={0} disabled>
                          Seleccionar...
                        </option>
                        {regimenesFiscales.map((item) => {
                          // No aplica al tipo de persona del RFC: deshabilitada con su
                          // motivo, salvo la elegida y la guardada (para volver a ella).
                          const mismatch = regimenRfcMismatchReason(item, currentRfc);
                          return (
                            <option
                              key={item.id_sat_regimen_fiscal}
                              value={item.id_sat_regimen_fiscal}
                              disabled={isRegimenOptionDisabled(item, {
                                rfc: currentRfc,
                                selectedId: field.state.value,
                                savedRegimenId: regimenRfc.savedRegimenId,
                              })}
                              className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                            >
                              {item.codigo} - {item.descripcion}
                              {mismatch ? ` (${mismatch})` : ""}
                            </option>
                          );
                        })}
                      </FormSelect>
                      {/* Región viva siempre montada: un lector de pantalla anuncia el
                          aviso cuando aparece. Vacía es `sr-only` (fuera del flujo):
                          no deja hueco bajo el select ni cambia el espaciado. */}
                      <p
                        role="status"
                        className={
                          showRegimenRfcNotice
                            ? "ml-1 mt-2 flex items-start gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300"
                            : "sr-only"
                        }
                      >
                        {showRegimenRfcNotice ? (
                          <>
                            <ExclamationTriangleIcon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {regimenRfc.notice}
                          </>
                        ) : null}
                      </p>
                    </div>
                    <CsfRegimenHint
                      outcome={csf.regimen}
                      selectedId={currentRegimen}
                      onPick={(id) => {
                        field.handleChange(id);
                        clearFieldErrors("sat_regimen_fiscal");
                      }}
                    />
                  </div>
                )}
              </form.Field>
              <form.Field name="sat_uso_cfdi">
                {(field) => (
                  <FormSelect
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={String(field.state.value)}
                    onChange={(event) => {
                      field.handleChange(Number(event.target.value));
                      clearFieldErrors("sat_uso_cfdi");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("sat_uso_cfdi", field.state.value);
                    }}
                    label="Uso de CFDI"
                    error={getError("sat_uso_cfdi")}
                  >
                    <option value={0} disabled>
                      Seleccionar...
                    </option>
                    {usosCfdi.map((item) => (
                      <option
                        key={item.id_sat_uso_cfdi}
                        value={item.id_sat_uso_cfdi}
                        className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
                      >
                        {item.codigo} - {item.descripcion}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </form.Field>
              <form.Field name="curp">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    maxLength={18}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("curp");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("curp", field.state.value);
                    }}
                    label="CURP"
                    placeholder="CURP (opcional)"
                    forceUppercase
                    error={getError("curp")}
                  />
                )}
              </form.Field>
              <form.Field name="direccion_fiscal">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("direccion_fiscal");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("direccion_fiscal", field.state.value);
                    }}
                    label="Dirección fiscal"
                    placeholder="Dirección fiscal"
                    forceUppercase
                    error={getError("direccion_fiscal")}
                  />
                )}
              </form.Field>
              <form.Field name="numero_exterior">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    maxLength={20}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("numero_exterior");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("numero_exterior", field.state.value);
                    }}
                    label="Número exterior"
                    placeholder="Núm. ext."
                    forceUppercase
                    error={getError("numero_exterior")}
                  />
                )}
              </form.Field>
              <form.Field name="numero_interior">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    maxLength={20}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("numero_interior");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("numero_interior", field.state.value);
                    }}
                    label="Número interior"
                    placeholder="Núm. int. (opcional)"
                    forceUppercase
                    error={getError("numero_interior")}
                  />
                )}
              </form.Field>
              <form.Field name="colonia">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("colonia");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("colonia", field.state.value);
                    }}
                    label="Colonia"
                    placeholder="Colonia"
                    forceUppercase
                    error={getError("colonia")}
                  />
                )}
              </form.Field>
              <form.Field name="codigo_postal">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    {...getCodigoPostalInputProps(currentRfc)}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("codigo_postal");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("codigo_postal", field.state.value);
                    }}
                    label="Código Postal"
                    placeholder="C.P."
                    error={getError("codigo_postal")}
                  />
                )}
              </form.Field>
              <form.Field name="delegacion">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    maxLength={120}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("delegacion");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("delegacion", field.state.value);
                    }}
                    label="Municipio o delegación"
                    placeholder="Municipio o delegación"
                    forceUppercase
                    error={getError("delegacion")}
                  />
                )}
              </form.Field>
              <form.Field name="ciudad">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("ciudad");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("ciudad", field.state.value);
                    }}
                    label="Ciudad"
                    placeholder="Ciudad"
                    forceUppercase
                    error={getError("ciudad")}
                  />
                )}
              </form.Field>
              <form.Field name="estado">
                {(field) => (
                  <FormInput
                    name={field.name}
                    className={COMPACT_FIELD_CLS}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearFieldErrors("estado");
                    }}
                    onBlur={() => {
                      field.handleBlur();
                      validateField("estado", field.state.value);
                    }}
                    label="Estado"
                    placeholder="Estado"
                    forceUppercase
                    error={getError("estado")}
                  />
                )}
              </form.Field>
            </div>
        </FormSection>

        {showCreditFields ? (
        <FormSection title="Crédito" description="Condiciones de crédito del cliente">
          <div className={SECTION_GRID_CLS}>
              {/* Texto, no `type="number"`: sin validación nativa que
                  corte el envío antes que Zod (mismo patrón que los importes
                  de `PaymentForm`). Vacío equivale a 0. */}
              <form.Field name="dias_credito">
                {(field) => (
                  <div className="space-y-2">
                    <FormInput
                      name={field.name}
                      className={COMPACT_FIELD_CLS}
                      inputMode="numeric"
                      value={field.state.value}
                      onChange={(event) => {
                        // Sin saneado: lo tecleado llega tal cual al esquema, que
                        // rechaza con su mensaje todo lo que no sea un entero de
                        // 0 a 365 (`-1`, `1.5`, `1,5`...) en vez de cambiarlo.
                        field.handleChange(event.target.value);
                        clearFieldErrors("dias_credito");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("dias_credito", field.state.value);
                      }}
                      label="Días de crédito"
                      placeholder="0"
                      error={getError("dias_credito")}
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Se usan para calcular el vencimiento de las facturas que se registran sin
                      fecha de vencimiento.
                    </p>
                  </div>
                )}
              </form.Field>
              <form.Field name="limite_credito">
                {(field) => (
                  <div className="space-y-2">
                    <MoneyInput
                      allowNegative
                      name={field.name}
                      className={COMPACT_FIELD_CLS}
                      value={field.state.value}
                      onValueChange={(raw) => {
                        field.handleChange(
                          sanitizeDecimalInput(raw, 2, { keepLeadingMinus: true })
                        );
                        clearFieldErrors("limite_credito");
                      }}
                      onBlur={() => {
                        field.handleBlur();
                        validateField("limite_credito", field.state.value);
                      }}
                      label="Límite de crédito"
                      placeholder="0.00"
                      error={getError("limite_credito")}
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Es informativo: no bloquea pedidos ni facturas.
                    </p>
                  </div>
                )}
              </form.Field>
            </div>
        </FormSection>
        ) : null}

        <div className="space-y-4 pt-1">
          {/* Junto a los botones y no bajo Correo: en el alta aparece al verificar
              el RFC, cuando Correo ya quedó arriba, fuera de la vista. */}
          {facturamaWarning && (
            <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
              <ExclamationTriangleIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {facturamaWarning}
            </p>
          )}
          <FormErrorBanner message={formError} />

          <div className="flex justify-end gap-3">
            <FormCancelButton
              onClick={() => {
                handleReset();
                handleResetRfcValidation();
                csf.clear();
              }}
              disabled={isPending}
            />
            <FormSubmitButton
              isPending={isPending}
              loadingLabel={isEditing ? "Actualizando..." : "Guardando..."}
            >
              {isEditing ? "Actualizar Cliente" : "Registrar Cliente"}
            </FormSubmitButton>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
