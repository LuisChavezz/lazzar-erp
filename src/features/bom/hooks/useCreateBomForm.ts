"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useForm } from "@tanstack/react-form";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { useSessionCompany } from "@/src/features/workspace/hooks/useSessionCompany";
import {
  ListaMaterialFormSchema,
  type ListaMaterialFormValues,
  type MateriaPrimaDetalleFormValues,
} from "@/src/features/bom/schemas/bom.schema";
import { useCreateListaMaterial } from "@/src/features/bom/hooks/useCreateListaMaterial";
import { bomCreateFieldErrors } from "@/src/features/bom/utils/bomCreateFieldErrors";
import {
  createMaterialRowActions,
  keepMaterialRows,
  withColorOnlyIfChosen,
} from "@/src/features/bom/utils/materialColorRows";
import toast from "react-hot-toast";
import { getSessionCompanyBlockMessage } from "@/src/features/workspace/utils/sessionCompanyMessages";

interface UseCreateBomFormParams {
  /** Variante de producto de la lista — becomes `producto_variante`. */
  productoVarianteId: number;
  /** Called after the lista de materiales is created successfully. */
  onSuccess: () => void;
}

const newMaterialRow = (
  componente: number,
  unidad: number | null,
): MateriaPrimaDetalleFormValues => ({
  variante_produccion: null,
  componente,
  componente_variante: null,
  cantidad: 1,
  // La unidad del catálogo, si el material ya tiene; si no, se elige.
  unidad: unidad ?? 0,
  obligatorio: true,
  observaciones: "",
});

/**
 * useCreateBomForm
 *
 * Encapsulates all TanStack Form logic for creating a lista de materiales.
 * Mirrors the project's form convention: `useForm` with plain `defaultValues`,
 * manual Zod validation via `safeParse` on submit, and a `getError` helper that
 * returns a {@link FormFieldError} for the shared form primitives.
 *
 * Validation errors are keyed by their Zod issue path joined with "." — e.g.
 * `materia_prima_detalle.0.cantidad` — so per-item fields can look up their own
 * error. Los del servidor por renglón llegan con esas mismas llaves
 * (`bomCreateFieldErrors`).
 *
 * Vive en el orquestador del asistente (`BomStepManager`), no en un paso: los
 * pasos se desmontan al cambiar, y así regresar al Paso 1 conserva lo capturado
 * de los materiales que sigan seleccionados (`setMaterials`).
 */
export function useCreateBomForm({
  productoVarianteId,
  onSuccess,
}: UseCreateBomFormParams) {
  // Empresa de la sesión (EC-842). El backend la toma de `user.empresa` y
  // responde 400 sin ella, así que sin empresa confirmada no se envía.
  const sessionCompany = useSessionCompany();

  const { mutateAsync: createListaMaterial, isPending } =
    useCreateListaMaterial();

  // Errores de validación cliente, indexados por ruta ("a.0.b").
  const [errors, setErrors] = useState<Record<string, string>>({});

  const form = useForm({
    defaultValues: {
      producto_variante: productoVarianteId,
      variante_produccion: null,
      version: 1,
      observaciones: "",
      materia_prima_detalle: [] as MateriaPrimaDetalleFormValues[],
    } as ListaMaterialFormValues,
    onSubmit: async ({ value }) => {
      if (sessionCompany.status !== "ready") {
        toast.error(getSessionCompanyBlockMessage(sessionCompany.status), { id: "bom-sin-empresa" });
        return;
      }
      // La empresa se toma al enviar (no al montar): si la sesión aún cargaba
      // al abrir el asistente, el valor inicial habría quedado vacío.
      const parsed = ListaMaterialFormSchema.safeParse({
        ...value,
        empresa: sessionCompany.companyId,
      });

      if (!parsed.success) {
        const nextErrors: Record<string, string> = {};
        parsed.error.issues.forEach((issue) => {
          const key = issue.path.join(".");
          if (!nextErrors[key]) {
            nextErrors[key] = issue.message;
          }
        });
        setErrors(nextErrors);
        return;
      }

      setErrors({});

      try {
        await createListaMaterial({
          ...parsed.data,
          materia_prima_detalle: parsed.data.materia_prima_detalle.map(withColorOnlyIfChosen),
        });
        onSuccess();
      } catch (error) {
        // El toast de error lo maneja el hook de mutación; aquí, su renglón.
        setErrors(bomCreateFieldErrors(error));
      }
    },
  });

  // Entrega el error de un campo (por ruta) en el shape que esperan los
  // componentes de formulario compartidos.
  const getError = (path: string): FormFieldError | undefined =>
    errors[path] ? { message: errors[path] } : undefined;

  // Limpia el error de un campo cuando su valor cambia.
  const clearError = (path: string) => {
    setErrors((prev) => {
      if (!(path in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[path];
      return next;
    });
  };

  /**
   * Fija los materiales elegidos en el Paso 1. Los que siguen seleccionados
   * CONSERVAN lo ya capturado, con todos sus colores; los nuevos entran con los defaults. Se limpian los
   * errores: los índices por renglón dejan de corresponder.
   */
  const setMaterials = (
    componentIds: readonly number[],
    unitById: ReadonlyMap<number, number | null>,
  ) => {
    form.setFieldValue(
      "materia_prima_detalle",
      keepMaterialRows(form.getFieldValue("materia_prima_detalle"), componentIds, (componente) =>
        newMaterialRow(componente, unitById.get(componente) ?? null),
      ),
    );
    setErrors({});
  };

  const rowActions = createMaterialRowActions<MateriaPrimaDetalleFormValues>({
    getRows: () => form.getFieldValue("materia_prima_detalle"),
    setRows: (rows) => form.setFieldValue("materia_prima_detalle", rows),
    // La unidad es la del material: la ya elegida vale para sus otros colores.
    makeRow: (source) => newMaterialRow(source.componente, source.unidad),
    onIndexesShifted: () => setErrors({}),
  });

  // Delega el submit del <form> en TanStack Form.
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    isSubmitting: isPending,
    getError,
    clearError,
    setMaterials,
    ...rowActions,
    handleFormSubmit,
  };
}

export type CreateBomForm = ReturnType<typeof useCreateBomForm>;
