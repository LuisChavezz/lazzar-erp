"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useColors } from "@/src/features/colors/hooks/useColors";
import {
  createMaterialRowActions,
  keepMaterialRows,
} from "@/src/features/bom/utils/materialColorRows";
import type { FormFieldError } from "@/src/utils/getFieldError";
import type {
  SampleProductionVariant,
  SampleSkuOnboardingPayload,
  SpecialOrderLine,
} from "../interfaces/special-order.interface";
import {
  buildSampleSkuOnboardingSchema,
  type SampleSkuOnboardingFormValues,
  type SampleSkuOnboardingMaterialFormValues,
} from "../schemas/sample-sku-onboarding.schema";
import {
  getCatalogAltaState,
  getDefaultAltaCatalogo,
  resolveAltaCatalogo,
} from "../utils/catalogAlta";
import { isPendingTalla } from "../utils/lineSkuStatus";
import { buildSampleMaterialPayload } from "../utils/sampleMaterialConsumption";
import { type ChosenSampleColor, getSampleSkuPreview } from "../utils/sampleSkuPreview";
import { useCreateSampleSkuOnboarding } from "./useCreateSampleSkuOnboarding";

interface UseSampleSkuOnboardingFormParams {
  pedidoId: number;
  line: SpecialOrderLine;
  /** Tras un alta exitosa, con lo que creó el backend: el asistente muestra el resultado. */
  onSuccess: (variants: SampleProductionVariant[]) => void;
  /**
   * El backend rechazó el color y la línea lo captura en el Paso 1: el
   * asistente regresa ahí para que el error quede a la vista.
   */
  onColorRejected: () => void;
}

/** Defaults del backend: desperdicio 0, obligatorio `true`; igual en todas las tallas. */
const newMaterialRow = (
  componente: number,
  unidad: number | null,
): SampleSkuOnboardingMaterialFormValues => ({
  componente,
  componente_variante: null,
  cantidad: "",
  // La unidad del producto, si la tiene; si no, el usuario la elige.
  unidad: unidad ?? 0,
  desperdicio: "0",
  obligatorio: true,
  varia_por_talla: false,
  cantidad_por_talla: {},
});

/**
 * Formulario del alta de SKU de muestra. Vive en el orquestador del asistente
 * (no en un paso), así que sobrevive al ir y volver entre pasos.
 *
 * Misma convención que `useCreateBomForm`: `useForm` con `defaultValues`
 * planos, validación Zod manual con `safeParse` al enviar y errores indexados
 * por la ruta del issue unida con "." (`materia_prima_detalle.0.cantidad`).
 * Los errores del servidor llegan con esas mismas llaves (ver
 * `parseSampleSkuOnboardingError`).
 */
export function useSampleSkuOnboardingForm({
  pedidoId,
  line,
  onSuccess,
  onColorRejected,
}: UseSampleSkuOnboardingFormParams) {
  // El detalle no expone el id del color: solo se sabe si la línea tiene uno.
  const requiresColor = line.color_nombre === null;

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  // Valor inicial de la casilla de catálogo: el heredado de la línea AL ABRIR.
  // Fijo en estado para que un refetch no reemplace la elección del usuario.
  const [initialAltaCatalogo] = useState(() =>
    getDefaultAltaCatalogo(getCatalogAltaState(line)),
  );

  const { mutateAsync: createOnboarding, isPending } = useCreateSampleSkuOnboarding(
    pedidoId,
    (parsed) => {
      const { color: colorError, ...restErrors } = parsed.fieldErrors;
      if (colorError && requiresColor) {
        setErrors(parsed.fieldErrors);
        setFormError(parsed.formError ?? null);
        onColorRejected();
        return;
      }
      // Línea CON color: no hay selector donde pintar el error, va al aviso.
      setErrors(restErrors);
      setFormError(parsed.formError ?? colorError ?? null);
    },
  );

  // El color elegido solo cuenta en una línea sin color; `useColors` comparte
  // caché con el selector del Paso 1. Elegido pero sin datos del catálogo
  // (cargando o ausente) NO equivale a "sin elegir".
  const { colors, isLoading: isLoadingColors } = useColors();
  const resolveChosenColor = (colorId: number): ChosenSampleColor => {
    if (!requiresColor || colorId <= 0) return null;
    const color = colors.find((option) => option.id === colorId);
    if (color) return { codigo: color.codigo };
    return isLoadingColors ? "loading" : "unavailable";
  };

  const form = useForm({
    defaultValues: {
      color: 0,
      materia_prima_detalle: [],
      alta_catalogo: initialAltaCatalogo,
    } as SampleSkuOnboardingFormValues,
    onSubmit: async ({ value }) => {
      // Las tallas que el alta genera AHORA (un refetch pudo cambiar cuáles).
      const pendingTallas = line.tallas.filter(isPendingTalla);
      const tallaIds = pendingTallas.map((talla) => talla.id);
      const parsed = buildSampleSkuOnboardingSchema(requiresColor, pendingTallas).safeParse(value);

      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          nextErrors[key] ??= issue.message;
        });
        setErrors(nextErrors);
        setFormError(nextErrors.materia_prima_detalle ?? null);
        if (nextErrors.color) onColorRejected();
        return;
      }

      // Se recalcula con lo que se envía (no con valores del render): un color
      // sin código, o cuyo código aún no se conoce, haría fallar el alta.
      const { blocker } = getSampleSkuPreview(line, resolveChosenColor(parsed.data.color));
      if (blocker) {
        setErrors({});
        setFormError(blocker);
        return;
      }

      setErrors({});
      setFormError(null);

      const payload: SampleSkuOnboardingPayload = {
        pedido_detalle_id: line.id,
        ...(requiresColor ? { color: parsed.data.color } : {}),
        // `cantidad_por_talla` solo con ajustes, y solo de las tallas que se generan.
        materia_prima_detalle: parsed.data.materia_prima_detalle.map((material) =>
          buildSampleMaterialPayload(material, tallaIds),
        ),
        // Solo `true`, y con el estado de la línea AHORA: un refetch pudo dejarla
        // sin categoría después de marcar la casilla.
        ...(resolveAltaCatalogo(getCatalogAltaState(line), parsed.data.alta_catalogo)
          ? { alta_catalogo: true }
          : {}),
      };

      try {
        onSuccess(await createOnboarding(payload));
      } catch {
        // El error ya se repartió en `onServerError` y el toast lo emite la mutación.
      }
    },
  });

  // Vista previa del SKU por talla para el render (el envío la recalcula).
  const chosenColorId = useStore(form.store, (state) => state.values.color);
  const skuPreview = getSampleSkuPreview(line, resolveChosenColor(chosenColorId));
  const catalogAlta = getCatalogAltaState(line);

  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  const clearError = (path: string) => {
    setErrors((prev) => {
      if (!(path in prev)) return prev;
      const next = { ...prev };
      delete next[path];
      return next;
    });
  };

  /** Valida el color antes de avanzar del Paso 1. `true` si se puede continuar. */
  const validateColor = (): boolean => {
    if (!requiresColor || form.getFieldValue("color") > 0) return true;
    setErrors((prev) => ({ ...prev, color: "Selecciona el color de la línea" }));
    return false;
  };

  /**
   * Fija los materiales elegidos en el Paso 1. Los que siguen seleccionados
   * CONSERVAN lo ya capturado, con todos sus colores; los nuevos entran con los
   * defaults. Se limpian
   * los errores: los índices por renglón dejan de corresponder, y el color ya
   * se validó para llegar aquí.
   */
  const setMaterials = (componentIds: number[], unitById?: ReadonlyMap<number, number | null>) => {
    form.setFieldValue(
      "materia_prima_detalle",
      keepMaterialRows(form.getFieldValue("materia_prima_detalle"), componentIds, (componente) =>
        newMaterialRow(componente, unitById?.get(componente) ?? null),
      ),
    );
    setErrors({});
    setFormError(null);
  };

  const rowActions = createMaterialRowActions<SampleSkuOnboardingMaterialFormValues>({
    getRows: () => form.getFieldValue("materia_prima_detalle"),
    setRows: (rows) => form.setFieldValue("materia_prima_detalle", rows),
    // La unidad es la del material: la ya elegida vale para sus otros colores.
    makeRow: (source) => newMaterialRow(source.componente, source.unidad),
    onIndexesShifted: () => {
      setErrors({});
      setFormError(null);
    },
  });

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    requiresColor,
    skuPreview,
    catalogAlta,
    isSubmitting: isPending,
    formError,
    getError,
    clearError,
    validateColor,
    setMaterials,
    ...rowActions,
    handleFormSubmit,
  };
}

export type SampleSkuOnboardingForm = ReturnType<typeof useSampleSkuOnboardingForm>;
