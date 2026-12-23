"use client";

import { useForm } from "@tanstack/react-form";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import toast from "react-hot-toast";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import { changedValues } from "@/src/utils/changedValues";
import { trimTextValues } from "@/src/utils/trimTextValues";
import { useCompanyBranches } from "../../branches/hooks/useCompanyBranches";
import { NO_BRANCH } from "../../branches/utils/branchSelectOptions";
import { useCreateSerieFolio } from "./useCreateSerieFolio";
import { useUpdateSerieFolio } from "./useUpdateSerieFolio";
import { SerieFolio } from "../interfaces/serie-folio.interface";
import {
  FOLIO_RANGE_MESSAGE,
  SerieFolioFormSchema,
  type SerieFolioFormField,
  type SerieFolioFormValues,
} from "../schemas/serie-folio.schema";
import { isFolioRangeValid } from "../utils/folioRange";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";

interface UseSerieFolioFormParams {
  onSuccess: () => void;
  serieFolioToEdit?: SerieFolio | null;
}

/**
 * Valores con que arranca la EDICIÓN. `prefijo` y `sufijo` guardados en `null`
 * abren como `""`; por eso los cambios se calculan contra estos valores y no contra
 * la fila: si no se tocan, el `null` se conserva (EC-1174).
 */
const serieFolioEditValues = (serieFolio: SerieFolio): SerieFolioFormValues => ({
  tipo_documento: serieFolio.tipo_documento,
  serie: serieFolio.serie,
  folio_inicial: serieFolio.folio_inicial,
  folio_final: serieFolio.folio_final,
  prefijo: serieFolio.prefijo ?? "",
  sufijo: serieFolio.sufijo ?? "",
  relleno_ceros: serieFolio.relleno_ceros,
  separador: serieFolio.separador ?? "",
  incluir_anio: serieFolio.incluir_anio,
  reiniciar_anual: serieFolio.reiniciar_anual,
  sucursal: serieFolio.sucursal,
});

/**
 * Alta y edición de una serie. El registro se toma al MONTAR: cada apertura del
 * diálogo monta un formulario nuevo (`useDialogSession` en `SerieFolioList`).
 */
export function useSerieFolioForm({ onSuccess, serieFolioToEdit }: UseSerieFolioFormParams) {
  // Empresa de la sesión para el catálogo de sucursales, y sucursal del
  // workspace VALIDADA contra ese catálogo para el valor inicial: la persistida
  // puede estar obsoleta o ser de otra empresa (`useValidWorkspaceBranchId`).
  const companyId = useSessionCompanyId();
  const { branchId: workspaceBranchId } = useValidWorkspaceBranchId();
  const {
    branches,
    hasLoaded: hasLoadedBranches,
    isLoading: isLoadingBranches,
    isInitialError: isErrorBranches,
  } = useCompanyBranches(companyId);

  // Copia de cómo se ABRIÓ la edición (`null` en el alta): contra ella se calcula
  // qué cambió, aunque la lista se relea a media captura.
  const [original] = useState(() =>
    serieFolioToEdit
      ? { id: serieFolioToEdit.id_serie_folio, values: serieFolioEditValues(serieFolioToEdit) }
      : null
  );
  const isEditing = original !== null;

  const {
    getError,
    setServerFieldError,
    setClientFieldError,
    clearClientFieldError,
    clearFieldErrors,
    replaceClientErrors,
    clearServerErrors,
    clearAllErrors,
  } = useFormFieldErrors<SerieFolioFormField>();
  const formRef = useRef<HTMLFormElement>(null);

  // ¿La regla cruzada de folios ya se disparó al menos una vez (por blur de
  // `folio_final` o por submit)? Mientras sea `true`, cada cambio de
  // `folio_inicial` la reevalúa. Ver `revalidateFolioRange`.
  const folioRangeFiredRef = useRef(false);

  // Define estado base para crear nuevas series y folios.
  const emptyValues = useMemo<SerieFolioFormValues>(
    () => ({
      tipo_documento: "",
      serie: "",
      folio_inicial: 1,
      folio_final: 9999,
      prefijo: "",
      sufijo: "",
      relleno_ceros: 4,
      separador: "-",
      incluir_anio: false,
      reiniciar_anual: false,
      sucursal: workspaceBranchId ?? NO_BRANCH,
    }),
    [workspaceBranchId]
  );

  const initialValues = original?.values ?? emptyValues;

  const { mutateAsync: createSerieFolio, isPending: isCreating } = useCreateSerieFolio(setServerFieldError);
  const { mutateAsync: updateSerieFolio, isPending: isUpdating } = useUpdateSerieFolio(setServerFieldError);

  // Valida todo el formulario antes de enviar y genera mapa de errores por campo.
  // Devuelve los valores ya recortados, que son los que se envían, o `null`.
  const validateForm = (values: SerieFolioFormValues): SerieFolioFormValues | null => {
    const parsed = SerieFolioFormSchema.safeParse(values);
    if (parsed.success) {
      replaceClientErrors({});
      return parsed.data;
    }

    const nextErrors: Partial<Record<SerieFolioFormField, string>> = {};
    parsed.error.issues.forEach((issue) => {
      const field = issue.path[0] as SerieFolioFormField;
      if (field === "folio_final" && issue.message === FOLIO_RANGE_MESSAGE) {
        folioRangeFiredRef.current = true;
      }
      if (!field || nextErrors[field]) {
        return;
      }
      nextErrors[field] = issue.message;
    });
    replaceClientErrors(nextErrors);
    return null;
  };

  // Centraliza submit de creación/edición, limpieza y callbacks.
  const form = useForm({
    defaultValues: initialValues,
    onSubmit: async ({ value }) => {
      clearServerErrors();

      const values = validateForm(value);
      if (!values) {
        return;
      }

      try {
        if (original) {
          const changes = changedValues(trimTextValues(original.values), values);
          // Los extremos del rango viajan juntos aunque cambie uno: el backend no lo
          // valida, y uno solo podría quedar invertido contra el que otra persona guardó
          // entretanto, con lo que la serie ya no genera folios. Se acepta que esto pise
          // ese otro extremo (EC-1174).
          if ("folio_inicial" in changes || "folio_final" in changes) {
            changes.folio_inicial = values.folio_inicial;
            changes.folio_final = values.folio_final;
          }
          if (Object.keys(changes).length === 0) {
            toast("No hay cambios que guardar.");
          } else {
            await updateSerieFolio({ id_serie_folio: original.id, changes });
          }
        } else {
          await createSerieFolio(values);
          form.reset(emptyValues);
        }
        onSuccess();
      } catch {
        // El `onError` de la mutación ya avisó y pintó los errores por campo.
      }
    },
  });

  // La sucursal del workspace se valida de forma asíncrona (catálogo y sesión):
  // si llega después de montar, `defaultValues` ya no se aplica cuando el
  // formulario se tocó. Se rellena aquí, solo en un alta y solo mientras el
  // usuario no haya elegido una (el campo sigue en "Seleccionar..."). Nunca
  // pisa una elección: "Seleccionar..." está deshabilitada y no se puede volver
  // a ella a mano.
  useEffect(() => {
    if (isEditing || workspaceBranchId === null) return;
    if (form.getFieldValue("sucursal") !== NO_BRANCH) return;
    form.setFieldValue("sucursal", workspaceBranchId, { dontUpdateMeta: true });
  }, [isEditing, workspaceBranchId, form]);

  // Ejecuta validación puntual en blur para el campo modificado.
  const validateField = (field: SerieFolioFormField, value: SerieFolioFormValues[SerieFolioFormField]) => {
    const fieldSchema = SerieFolioFormSchema.shape[field];
    const parsed = fieldSchema.safeParse(value);

    // El schema de UN campo de `folio_final` no compara con el inicial, así que sin
    // esto su blur borraba el error de la regla cruzada aunque el rango
    // siguiera inválido. Por eso su blur evalúa también la regla, con el folio
    // inicial vigente. Mismo arreglo que el blur de `hora_salida` en turnos.
    if (
      field === "folio_final" &&
      parsed.success &&
      !isFolioRangeValid(form.getFieldValue("folio_inicial"), value as number | null)
    ) {
      folioRangeFiredRef.current = true;
      setClientFieldError("folio_final", FOLIO_RANGE_MESSAGE);
      return false;
    }

    if (parsed.success) {
      clearClientFieldError(field);
      return true;
    }

    setClientFieldError(field, parsed.error.issues[0]?.message ?? "Valor inválido");
    return false;
  };

  /**
   * Reevalúa la regla cruzada de folios cuando cambia `folio_inicial`.
   *
   * El `refine` deja su error bajo `folio_final`, pero `clearFieldErrors` solo
   * limpia el campo que se editó: si el usuario corregía el rango moviendo
   * `folio_inicial`, el mensaje seguía bajo `folio_final` aunque ya no aplicara.
   *
   * Reevalúa en AMBOS sentidos (limpia o repone), no solo limpia: al teclear en
   * un `<input type="number">` cada dígito emite un valor intermedio ("150"
   * pasa por 1 y 15) que puede cumplir la regla un instante. Si solo limpiara,
   * uno de esos borraría el error aunque el folio final siga siendo inválido;
   * reevaluando en cada cambio, el estado sigue siempre al último valor.
   *
   * Solo actúa si la regla YA SE DISPARÓ al menos una vez
   * (`folioRangeFiredRef`), sea por el blur de `folio_final` o por un submit.
   * La guarda NO es "hubo un submit" —el error también nace del blur, con
   * `submissionAttempts` aún en 0— ni "el error está visible ahora": un valor
   * intermedio lo borra un instante y una guarda por visibilidad dejaría de
   * reevaluar justo cuando llega el valor definitivo. Mismo arreglo que
   * `revalidateHoraRange` en turnos.
   *
   * Un campo vacío llega como `null` y sí se evalúa: sin folio inicial (o en 0)
   * la serie empieza en 1, y sin folio final no hay límite. Un valor que ya es
   * inválido por sí solo (inicial negativo, final menor a 1) tiene su propio
   * error: la regla cruzada no aplica y no se toca nada.
   * Solo escribe estado de errores, nunca dispara validaciones: no hay ciclo.
   */
  const revalidateFolioRange = (folioInicial: number | null, folioFinal: number | null) => {
    if (
      !folioRangeFiredRef.current ||
      (folioInicial !== null && folioInicial < 0) ||
      (folioFinal !== null && folioFinal < 1)
    ) {
      return;
    }

    if (isFolioRangeValid(folioInicial, folioFinal)) {
      clearFieldErrors("folio_final");
    } else {
      setClientFieldError("folio_final", FOLIO_RANGE_MESSAGE);
    }
  };

  // Unifica estado de bloqueo por mutaciones y envío actual.
  const isPending = isCreating || isUpdating;

  // Restablece valores por modo y limpia errores acumulados.
  const handleReset = () => {
    form.reset(initialValues);
    folioRangeFiredRef.current = false;
    clearAllErrors();
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  // Encapsula submit del DOM y delega el flujo al formulario.
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    formRef,
    isEditing,
    isPending,
    branches,
    hasLoadedBranches,
    /** Sucursal guardada de la serie que se edita; `NO_BRANCH` en el alta. */
    originalBranchId: original?.values.sucursal ?? NO_BRANCH,
    isLoadingBranches,
    isErrorBranches,
    getError,
    clearFieldErrors,
    revalidateFolioRange,
    validateField,
    handleReset,
    handleFormSubmit,
  };
}
