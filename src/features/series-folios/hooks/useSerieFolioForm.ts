"use client";

import { useForm } from "@tanstack/react-form";
import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { FormFieldError } from "../../../utils/getFieldError";
import { useCompanyBranches } from "../../branches/hooks/useCompanyBranches";
import { NO_BRANCH } from "../../branches/utils/branchSelectOptions";
import { useCreateSerieFolio } from "./useCreateSerieFolio";
import { useUpdateSerieFolio } from "./useUpdateSerieFolio";
import { SerieFolio } from "../interfaces/serie-folio.interface";
import {
  FOLIO_RANGE_MESSAGE,
  SerieFolioFormSchema,
  SerieFolioFormValues,
} from "../schemas/serie-folio.schema";
import { isFolioRangeValid } from "../utils/folioRange";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";

interface UseSerieFolioFormParams {
  onSuccess: () => void;
  serieFolioToEdit?: SerieFolio | null;
}

type SerieFolioFormField = keyof SerieFolioFormValues;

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

  // Determina si se está editando una serie existente.
  const isEditing = Boolean(serieFolioToEdit?.id_serie_folio);

  // Mantiene separados errores de validación local y de backend.
  const [clientErrors, setClientErrors] = useState<Partial<Record<SerieFolioFormField, string>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<SerieFolioFormField, string>>>({});
  const [isLoading, setIsLoading] = useState(false);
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

  // Deriva valores para edición a partir de la entidad seleccionada.
  const editValues = useMemo<SerieFolioFormValues>(() => {
    if (!serieFolioToEdit) {
      return emptyValues;
    }

    return {
      tipo_documento: serieFolioToEdit.tipo_documento,
      serie: serieFolioToEdit.serie,
      folio_inicial: serieFolioToEdit.folio_inicial,
      folio_final: serieFolioToEdit.folio_final,
      prefijo: serieFolioToEdit.prefijo ?? "",
      sufijo: serieFolioToEdit.sufijo ?? "",
      relleno_ceros: serieFolioToEdit.relleno_ceros,
      separador: serieFolioToEdit.separador ?? "",
      incluir_anio: serieFolioToEdit.incluir_anio,
      reiniciar_anual: serieFolioToEdit.reiniciar_anual,
      sucursal: serieFolioToEdit.sucursal,
    };
  }, [emptyValues, serieFolioToEdit]);

  // Traduce errores de mutaciones al estado de errores del formulario.
  const setHookError = (field: SerieFolioFormField, error: { message?: string }) => {
    if (!error?.message) {
      return;
    }
    setServerErrors((prev) => ({ ...prev, [field]: error.message as string }));
  };

  const { mutateAsync: createSerieFolio, isPending: isCreating } = useCreateSerieFolio(setHookError);
  const { mutateAsync: updateSerieFolio, isPending: isUpdating } = useUpdateSerieFolio(setHookError);

  // Limpia los errores de un campo al actualizar su valor.
  const clearFieldErrors = (field: SerieFolioFormField) => {
    setClientErrors((prev) => {
      if (!(field in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
    setServerErrors((prev) => {
      if (!(field in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // Valida todo el formulario antes de enviar y genera mapa de errores por campo.
  // Devuelve los valores ya recortados, que son los que se envían, o `null`.
  const validateForm = (values: SerieFolioFormValues): SerieFolioFormValues | null => {
    const parsed = SerieFolioFormSchema.safeParse(values);
    if (parsed.success) {
      setClientErrors({});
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
    setClientErrors(nextErrors);
    return null;
  };

  // Expone un error unificado por campo priorizando backend sobre cliente.
  const getError = (field: SerieFolioFormField) => {
    const message = serverErrors[field] ?? clientErrors[field];
    return message ? ({ message } as FormFieldError) : undefined;
  };

  // Centraliza submit de creación/edición, limpieza y callbacks.
  const form = useForm({
    defaultValues: isEditing ? editValues : emptyValues,
    onSubmit: async ({ value }) => {
      setServerErrors({});

      const values = validateForm(value);
      if (!values) {
        return;
      }

      setIsLoading(true);
      try {
        if (isEditing && serieFolioToEdit) {
          await updateSerieFolio({
            ...serieFolioToEdit,
            ...values,
          });
          form.reset(editValues);
        } else {
          await createSerieFolio(values);
          form.reset(emptyValues);
        }

        folioRangeFiredRef.current = false;
        setClientErrors({});
        setServerErrors({});
        onSuccess();
      } finally {
        setIsLoading(false);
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
      setClientErrors((prev) => ({ ...prev, folio_final: FOLIO_RANGE_MESSAGE }));
      return false;
    }

    if (parsed.success) {
      setClientErrors((prev) => {
        if (!(field in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[field];
        return next;
      });
      return true;
    }

    const message = parsed.error.issues[0]?.message ?? "Valor inválido";
    setClientErrors((prev) => ({ ...prev, [field]: message }));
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
      setClientErrors((prev) =>
        prev.folio_final === FOLIO_RANGE_MESSAGE
          ? prev
          : { ...prev, folio_final: FOLIO_RANGE_MESSAGE }
      );
    }
  };

  // Unifica estado de bloqueo por mutaciones y envío actual.
  const isPending = isCreating || isUpdating || isLoading;

  // Restablece valores por modo y limpia errores acumulados.
  const handleReset = () => {
    form.reset(isEditing ? editValues : emptyValues);
    folioRangeFiredRef.current = false;
    setClientErrors({});
    setServerErrors({});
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

  // Genera key estable para controlar remount entre crear y editar.
  const formKey = isEditing ? `serie-folio-edit-${serieFolioToEdit?.id_serie_folio ?? "ready"}` : "serie-folio-new";

  return {
    form,
    formRef,
    formKey,
    isEditing,
    isPending,
    branches,
    hasLoadedBranches,
    /** Sucursal guardada de la serie que se edita; `NO_BRANCH` en el alta. */
    originalBranchId: serieFolioToEdit?.sucursal ?? NO_BRANCH,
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
