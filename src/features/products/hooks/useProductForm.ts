"use client";

import { useForm } from "@tanstack/react-form";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { FormEvent } from "react";
import toast from "react-hot-toast";
import { changedValues } from "@/src/utils/changedValues";
import { useCatalogFieldValue } from "@/src/hooks/useCatalogFieldValue";
import type { FormFieldError } from "../../../utils/getFieldError";
import {
  createProductEditSchema,
  ProductFormValues,
  ProductRequiredFields,
} from "../schemas/product.schema";
import { useProductCategories } from "../../product-categories/hooks/useProductCategories";
import { useUnitsOfMeasure } from "../../units-of-measure/hooks/useUnitsOfMeasure";
import { useTaxes } from "../../taxes/hooks/useTaxes";
import { useSatUnitCode } from "../../sat-unit-codes/hooks/useSatUnitSelector";
import { useProductTypes } from "../../product-types/hooks/useProductTypes";
import { getProductTypeLabelById } from "../../product-types/utils/productTypeLabel";
import { useSatProdservCode } from "../../sat-prodserv-codes/hooks/useSatProdservSelector";
import { useUpdateProduct } from "./useUpdateProduct";
import { Product, ProductPatch } from "../interfaces/product.interface";

interface UseProductFormParams {
  onSuccess: () => void;
  product: Product;
}

// `0` es "sin seleccionar" en los `<select>`; al backend viaja como `null`.
const toCatalogId = (id: number) => (id > 0 ? id : null);

type ProductFormField = keyof ProductFormValues;

/**
 * Campos de catálogo que pueden quedar vacíos en un producto que nunca los tuvo.
 * Si se vacían porque el catálogo dejó de traer lo elegido, no se guardan así:
 * se pide elegir otro valor (EC-1165). "Limpiar" vuelve a lo guardado.
 */
const UNAVAILABLE_MESSAGES = {
  unidad_medida: "La unidad elegida ya no está disponible. Elige otra.",
  impuesto: "El impuesto elegido ya no está disponible. Elige otro.",
} as const;

type OptionalCatalogField = keyof typeof UNAVAILABLE_MESSAGES;

interface ProductSubmitMeta {
  /** Campos vaciados por su catálogo en el momento de enviar. */
  emptiedFields: OptionalCatalogField[];
}

// Busca el primer campo inválido en orden visual y mueve el viewport al lugar correcto.
const scrollToFirstValidationError = (formElement: HTMLFormElement, issuePaths: string[]) => {
  if (issuePaths.length === 0) {
    return;
  }

  const normalizedIssuePaths = issuePaths.filter(Boolean);
  const controls = Array.from(formElement.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input, select, textarea"))
    .filter((element) => Boolean(element.name) && !element.disabled && !(element instanceof HTMLInputElement && element.type === "hidden"));

  const firstInvalidControl = controls.find((control) =>
    normalizedIssuePaths.some((path) => path === control.name || path.startsWith(`${control.name}.`) || control.name.startsWith(`${path}.`))
  );

  if (firstInvalidControl) {
    firstInvalidControl.scrollIntoView({ behavior: "smooth", block: "center" });
    firstInvalidControl.focus({ preventScroll: true });
    return;
  }
};

/**
 * Formulario de EDICIÓN de producto. No hay modo alta: los productos se crean
 * solo por el alta rápida (`product-onboarding`), que asigna el `codigo`.
 *
 * El registro se toma al MONTAR: cada apertura del diálogo monta un formulario
 * nuevo (`useDialogSession` en `ProductList`).
 */
export function useProductForm({ onSuccess, product }: UseProductFormParams) {
  // Carga catálogos requeridos para los selectores del formulario.
  const {
    categories,
    hasLoaded: hasLoadedCategories,
    isLoading: isLoadingProductCategories,
    isInitialError: isProductCategoriesError,
    error: productCategoriesError,
  } = useProductCategories();
  const {
    units,
    hasLoaded: hasLoadedUnits,
    isLoading: isLoadingUnits,
    isInitialError: isUnitsError,
    error: unitsError,
  } = useUnitsOfMeasure();
  const {
    taxes,
    hasLoaded: hasLoadedTaxes,
    isLoading: isLoadingTaxes,
    isInitialError: isTaxesError,
    error: taxesError,
  } = useTaxes();
  // Las claves SAT NO se precargan (EC-1041: prod-serv son 52 mil filas): se
  // resuelve solo la guardada, por su id, y el selector busca en el servidor.
  // Sin entrar en `catalogs`: si falla, el campo muestra el id y la edición sigue.
  const savedSatProdserv = useSatProdservCode(product.sat_prodserv);
  const savedSatUnit = useSatUnitCode(product.sat_unidad);
  // Solo para MOSTRAR el nombre del tipo (la respuesta del producto trae el
  // PK, no el `nombre`). Por eso no entra en `catalogs`: si falla o viene
  // vacío, la edición sigue y el tipo se muestra degradado.
  const {
    productTypes,
    isLoading: isLoadingProductTypes,
    isInitialError: isProductTypesError,
  } = useProductTypes();

  const formRef = useRef<HTMLFormElement | null>(null);

  // Separa errores de validación local y errores devueltos por backend.
  const [clientErrors, setClientErrors] = useState<Partial<Record<ProductFormField, string>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<ProductFormField, string>>>({});

  // Obligatoriedad de los campos condicionales: se lee del registro recibido
  // (el que había al abrir el formulario), no de lo que se va tecleando, así que
  // un campo que ya tenía valor no se puede vaciar y uno vacío no se exige.
  const requiredFields: ProductRequiredFields = {
    descripcion: Boolean(product.descripcion?.trim()),
    unidad_medida: product.unidad_medida !== null,
    impuesto: product.impuesto !== null,
    sat_prodserv: product.sat_prodserv !== null,
    sat_unidad: product.sat_unidad !== null,
  };
  const productSchema = createProductEditSchema(requiredFields);

  // `tipo` es de solo lectura: se fija en el alta rápida y no viaja en el PUT.
  // Un tipo ausente del catálogo (activos, en caché) se muestra como no disponible.
  const productTypeLabel = getProductTypeLabelById(product.tipo, productTypes, {
    isLoading: isLoadingProductTypes,
    isError: isProductTypesError,
  });

  // Valores guardados, fijos desde que se abrió: nada que cargue después los
  // cambia, así que nada reinicia lo que el usuario ya escribió (EC-1165). Un
  // valor que su catálogo no trae se vacía aparte, solo en su campo
  // (`resolveCatalogFields`, `clearUnavailableSatKeys`).
  const [editValues] = useState<ProductFormValues>(() => ({
    nombre: product.nombre,
    descripcion: product.descripcion ?? "",
    // La interfaz no lo declara nullable, pero hay productos sin categoría.
    categoria_producto: product.categoria_producto ?? 0,
    unidad_medida: product.unidad_medida ?? 0,
    impuesto: product.impuesto ?? 0,
    sat_prodserv: product.sat_prodserv ?? 0,
    sat_unidad: product.sat_unidad ?? 0,
    precio_base: parseFloat(product.precio_base) || 0,
    activo: product.activo,
  }));

  // Mismo criterio que el alta rápida: un catálogo que falló al cargar se
  // reporta como error, no como faltante (un error de red no significa que no
  // existan registros).
  const catalogs = [
    {
      label: "Categorías de producto",
      count: categories.length,
      isLoading: isLoadingProductCategories,
      isError: isProductCategoriesError,
      error: productCategoriesError,
    },
    {
      label: "Unidades de medida",
      count: units.length,
      isLoading: isLoadingUnits,
      isError: isUnitsError,
      error: unitsError,
    },
    {
      label: "Impuestos",
      count: taxes.length,
      isLoading: isLoadingTaxes,
      isError: isTaxesError,
      error: taxesError,
    },
  ];
  const catalogsError = catalogs.find((catalog) => catalog.isError)?.error ?? null;
  const missingItems = catalogs
    .filter((catalog) => !catalog.isLoading && !catalog.isError && catalog.count === 0)
    .map((catalog) => catalog.label);

  // Traduce errores de mutaciones al estado interno de errores por campo.
  const setHookError = (field: ProductFormField, error: { message?: string }) => {
    if (!error?.message) {
      return;
    }
    setServerErrors((prev) => ({ ...prev, [field]: error.message as string }));
  };

  const { mutateAsync: updateProduct, isPending } = useUpdateProduct(setHookError);

  // Limpia errores de cliente y servidor al modificar un campo.
  const clearFieldErrors = (field: ProductFormField) => {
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

  // Valida un campo en onBlur usando la regla puntual del schema.
  const validateField = (field: ProductFormField, value: ProductFormValues[ProductFormField]) => {
    const fieldSchema = productSchema.shape[field];
    const parsed = fieldSchema.safeParse(value);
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

  // Valida el formulario completo antes del submit y construye el mapa de errores.
  const validateForm = (values: ProductFormValues, emptiedFields: OptionalCatalogField[]) => {
    const parsed = productSchema.safeParse(values);
    if (parsed.success && emptiedFields.length === 0) {
      setClientErrors({});
      return true;
    }

    const nextErrors: Partial<Record<ProductFormField, string>> = {};
    const issuePaths: string[] = [];

    parsed.error?.issues.forEach((issue) => {
      const field = issue.path[0] as ProductFormField;
      issuePaths.push(String(field));
      if (!field || nextErrors[field]) {
        return;
      }
      nextErrors[field] = issue.message;
    });
    emptiedFields.forEach((field) => {
      if (nextErrors[field]) return;
      nextErrors[field] = UNAVAILABLE_MESSAGES[field];
      issuePaths.push(field);
    });

    setClientErrors(nextErrors);

    if (formRef.current) {
      setTimeout(() => {
        scrollToFirstValidationError(formRef.current!, issuePaths);
      }, 0);
    }

    return false;
  };

  // Prioriza mensajes de backend y mantiene compatibilidad con componentes de error.
  const getError = (field: ProductFormField) => {
    const message = serverErrors[field] ?? clientErrors[field];
    return message ? ({ message } as FormFieldError) : undefined;
  };

  const form = useForm({
    defaultValues: editValues,
    onSubmitMeta: { emptiedFields: [] } as ProductSubmitMeta,
    onSubmit: async ({ value, meta }) => {
      setServerErrors({});

      if (!validateForm(value, meta.emptiedFields)) {
        return;
      }

      // Solo lo que cambió (el formulario no tiene `tipo`, ver `ProductUpdate`).
      // Un catálogo sin seleccionar viaja como `null`: el backend lo admite vacío.
      const changes: ProductPatch = changedValues(editValues, value);
      for (const field of ["unidad_medida", "impuesto", "sat_prodserv", "sat_unidad"] as const) {
        if (field in changes) changes[field] = toCatalogId(value[field]);
      }

      try {
        if (Object.keys(changes).length === 0) {
          toast("No hay cambios que guardar.");
        } else {
          await updateProduct({ id: product.id, changes });
        }
        onSuccess();
      } catch {
        return;
      }
    },
  });

  // Una categoría, unidad o impuesto que su catálogo no trae se vacía, solo en
  // ese campo, cuando el catálogo carga o cambia.
  const categoryValue = useCatalogFieldValue({
    availableIds: hasLoadedCategories ? categories.map((category) => category.id) : null,
    read: () => form.getFieldValue("categoria_producto"),
    write: (id) => form.setFieldValue("categoria_producto", id, { dontUpdateMeta: true }),
  });
  const unitValue = useCatalogFieldValue({
    availableIds: hasLoadedUnits ? units.map((unit) => unit.id) : null,
    read: () => form.getFieldValue("unidad_medida"),
    write: (id) => {
      form.setFieldValue("unidad_medida", id, { dontUpdateMeta: true });
      clearFieldErrors("unidad_medida");
    },
  });
  const taxValue = useCatalogFieldValue({
    availableIds: hasLoadedTaxes ? taxes.map((tax) => tax.id) : null,
    read: () => form.getFieldValue("impuesto"),
    write: (id) => {
      form.setFieldValue("impuesto", id, { dontUpdateMeta: true });
      clearFieldErrors("impuesto");
    },
  });
  const resolveCatalogFields = () => {
    categoryValue.reapply();
    unitValue.reapply();
    taxValue.reapply();
  };

  // Opcionales que quedaron vacíos porque su catálogo dejó de traer lo elegido.
  const getEmptiedFields = (): OptionalCatalogField[] => [
    ...(unitValue.isEmptiedByCatalog() ? (["unidad_medida"] as const) : []),
    ...(taxValue.isEmptiedByCatalog() ? (["impuesto"] as const) : []),
  ];

  // En blur, el schema solo no basta: da por bueno ese vacío.
  const validateFieldOnBlur: typeof validateField = (field, value) => {
    if (!validateField(field, value)) return false;
    const emptied = getEmptiedFields().find((name) => name === field);
    if (!emptied) return true;
    setClientErrors((prev) => ({ ...prev, [emptied]: UNAVAILABLE_MESSAGES[emptied] }));
    return false;
  };

  // Una clave SAT guardada dada de baja (404: el catálogo solo sirve activas)
  // se vacía para que se elija otra. Solo ESE campo, y solo si sigue siendo la
  // guardada: el 404 llega cuando el usuario ya pudo teclear o elegir otra.
  const isSatProdservNotFound = savedSatProdserv.isNotFound;
  const isSatUnitNotFound = savedSatUnit.isNotFound;
  const clearUnavailableSatKeys = () => {
    if (isSatProdservNotFound && form.getFieldValue("sat_prodserv") === editValues.sat_prodserv) {
      form.setFieldValue("sat_prodserv", 0);
    }
    if (isSatUnitNotFound && form.getFieldValue("sat_unidad") === editValues.sat_unidad) {
      form.setFieldValue("sat_unidad", 0);
    }
  };
  const onSatKeyNotFound = useEffectEvent(clearUnavailableSatKeys);
  useEffect(() => {
    onSatKeyNotFound();
  }, [isSatProdservNotFound, isSatUnitNotFound]);

  // Restablece manualmente el formulario a los valores del producto y limpia errores.
  const handleReset = () => {
    form.reset(editValues);
    resolveCatalogFields();
    clearUnavailableSatKeys();
    setClientErrors({});
    setServerErrors({});
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  };

  // Encapsula submit del DOM y delega ejecución al formulario.
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit({ emptiedFields: getEmptiedFields() });
  };

  // Define key estable para remount entre productos.
  const formKey = `product-edit-${product.id}`;

  return {
    form,
    formRef,
    formKey,
    isPending,
    catalogsError,
    missingItems,
    categories,
    units,
    taxes,
    savedSatProdserv,
    savedSatUnit,
    requiredFields,
    productTypeLabel,
    getError,
    clearFieldErrors,
    validateField: validateFieldOnBlur,
    handleReset,
    handleFormSubmit,
  };
}
