"use client";

import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { scrollToFirstValidationError } from "@/src/utils/scrollToFirstValidationError";
import { toSendableDecimal } from "@/src/utils/decimal";
import { useProductSelectorTotal } from "../../products/hooks/useProductSelector";
import { getOnboardingMissingItems } from "../utils/onboardingPrerequisites";
import type { ProductSelectorItem } from "../../products/interfaces/product-selector.interface";
import { useColors } from "../../colors/hooks/useColors";
import { useSizesByCategory } from "../../sizes/hooks/useSizesByCategory";
import {
  VARIANT_PRODUCT_TYPE_IDS,
  productRequiresTalla,
} from "../../product-variants/constants/variantProductTypes";
import type { SetProductVariantError } from "../../product-variants/hooks/setProductVariantFieldErrors";
import {
  ProductVariantOnboardingFormSchema,
  createEmptyProductVariantOnboardingForm,
  type ProductVariantOnboardingFormField,
  type ProductVariantOnboardingFormValues,
} from "../schemas/product-variant-onboarding.schema";
import type {
  ProductVariantOnboardingPayload,
  ProductVariantOnboardingResult,
} from "../interfaces/product-variant-onboarding.interface";
import {
  buildSkuPreview,
  canGenerateSku,
  hasProscaiKey,
  usesOfficialSku,
} from "../utils/buildSkuPreview";
import { productLabel } from "@/src/utils/productCodes";
import { useCreateProductVariantOnboarding } from "./useCreateProductVariantOnboarding";

const TALLA_REQUIRED_MESSAGE = "La talla es requerida";

/** Regla condicional de talla (EC-252): solo obligatoria para productos PT. */
const validateTalla = (talla: number, requiresTalla: boolean): string | undefined =>
  requiresTalla && !(talla >= 1) ? TALLA_REQUIRED_MESSAGE : undefined;

type FieldErrors = Partial<Record<ProductVariantOnboardingFormField, string>>;

const isFormField = (field: string): field is ProductVariantOnboardingFormField =>
  field in ProductVariantOnboardingFormSchema.shape;

/**
 * Formulario de alta rápida de variante.
 *
 * Mismo esquema que `useProductOnboardingForm`: errores de cliente y de
 * servidor separados (gana el del servidor) y, tras el 201, se guarda la
 * variante creada para mostrar el SKU real que asignó el backend.
 *
 * Catálogos: el producto se busca en el servidor (`ProductSelectorDialog`,
 * productos activos de `VARIANT_PRODUCT_TYPE_IDS`), colores y tallas por
 * categoría del producto (`useSizesByCategory`). Un producto sin `codigo` (catálogo
 * oficial) usa el SKU oficial de Proscai (EC-1057): sus colores y tallas sin clave
 * Proscai se ofrecen deshabilitados. Solo sin `codigo` ni `cod_proscai` el backend
 * responde su 400 bajo `producto`; no se filtra: lo avisa la vista previa.
 *
 * Los errores de `sku` (SKU duplicado o demasiado largo) no tienen input propio:
 * van a `generalError`, que la UI pinta sobre los botones.
 */
export function useProductVariantOnboardingForm() {
  // El producto se elige en un selector que busca en el servidor
  // (`ProductSelectorDialog`: productos activos PT y COMPRAS, EC-886), así que
  // aquí no se descarga el catálogo. Solo se pregunta si hay alguno (una
  // fila), para el aviso de prerequisitos; ese conteo NO bloquea el formulario
  // ni el selector mientras carga o si falla.
  const { total: productTotal } = useProductSelectorTotal({ tipo_id: VARIANT_PRODUCT_TYPE_IDS });
  const { colors, isLoading: isLoadingColors, isInitialError: isColorsError, error: colorsError } =
    useColors();

  // Producto elegido en el selector: la fila completa que entrega el diálogo.
  const [pickedProduct, setPickedProduct] = useState<ProductSelectorItem | null>(null);

  const findProduct = (productId: number): ProductSelectorItem | undefined =>
    pickedProduct?.id === productId ? pickedProduct : undefined;

  const formRef = useRef<HTMLFormElement | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdVariant, setCreatedVariant] = useState<ProductVariantOnboardingResult | null>(null);
  const [clientErrors, setClientErrors] = useState<FieldErrors>({});
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [generalError, setGeneralError] = useState<string | null>(null);

  const [defaultValues] = useState<ProductVariantOnboardingFormValues>(
    createEmptyProductVariantOnboardingForm,
  );

  // Solo los colores (una lista que el formulario pinta) bloquean con su error.
  const catalogsError = isColorsError ? colorsError : null;

  // Solo se reporta un catálogo como faltante cuando cargó bien y vino vacío.
  const missingItems = getOnboardingMissingItems({
    productTotal,
    colors: isLoadingColors || isColorsError ? null : colors,
  });

  // El normalizador compartido reporta campos del formulario de variantes de
  // config; aquí `sku` no tiene input, así que se desvía al aviso general.
  const setHookError: SetProductVariantError = (field, error) => {
    if (!error.message) return;
    if (isFormField(field)) {
      setServerErrors((prev) => ({ ...prev, [field]: error.message as string }));
      return;
    }
    setGeneralError(error.message);
  };

  const { mutateAsync: createVariant, isPending: isCreating } =
    useCreateProductVariantOnboarding(setHookError);

  /** Editar un campo retira su aviso, venga del cliente o del servidor. */
  const clearFieldErrors = (field: ProductVariantOnboardingFormField) => {
    const drop = (prev: FieldErrors) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    };
    setClientErrors(drop);
    setServerErrors(drop);
    setGeneralError(null);
  };

  const getError = (field: ProductVariantOnboardingFormField): FormFieldError | undefined => {
    const message = serverErrors[field] ?? clientErrors[field];
    return message ? { message } : undefined;
  };

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setServerErrors({});
      setGeneralError(null);

      const requiresTalla = productRequiresTalla(findProduct(value.producto));
      const parsed = ProductVariantOnboardingFormSchema.safeParse(value);
      const nextErrors: FieldErrors = {};
      if (!parsed.success) {
        parsed.error.issues.forEach((issue) => {
          const field = issue.path[0] as ProductVariantOnboardingFormField;
          if (!field || nextErrors[field]) return;
          nextErrors[field] = issue.message;
        });
      }
      const tallaMessage = validateTalla(value.talla, requiresTalla);
      if (tallaMessage && !nextErrors.talla) nextErrors.talla = tallaMessage;

      setClientErrors(nextErrors);
      if (!parsed.success || Object.keys(nextErrors).length > 0) {
        scrollToFirstValidationError(formRef.current, Object.keys(nextErrors));
        return;
      }

      setIsSubmitting(true);
      try {
        // Exactamente los cuatro campos del serializer; nada de `sku` (lo
        // genera el backend), `nombre`, `empresa` ni `activo`.
        const payload: ProductVariantOnboardingPayload = {
          producto: parsed.data.producto,
          color: parsed.data.color,
          talla: requiresTalla ? parsed.data.talla : null,
          // El schema ya garantizó un decimal positivo, así que no es `null`.
          precio_base: toSendableDecimal(parsed.data.precio_base, 2) as string,
        };

        const variante = await createVariant(payload);
        setCreatedVariant(variante);
      } catch {
        // Errores ya repartidos por campo/aviso general y toast desde la
        // mutación. Se captura para que el rechazo no escape y el formulario
        // siga montado con los avisos visibles.
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  /** Valida UN campo (en blur); la talla además depende del producto elegido. */
  const validateField = (
    field: ProductVariantOnboardingFormField,
    value: ProductVariantOnboardingFormValues[ProductVariantOnboardingFormField],
  ) => {
    const parsed = ProductVariantOnboardingFormSchema.shape[field].safeParse(value);
    const conditionalMessage =
      field === "talla" && parsed.success
        ? validateTalla(Number(value), productRequiresTalla(findProduct(form.state.values.producto)))
        : undefined;

    if (parsed.success && !conditionalMessage) {
      setClientErrors((prev) => {
        if (!(field in prev)) return prev;
        const next = { ...prev };
        delete next[field];
        return next;
      });
      return true;
    }
    const message =
      conditionalMessage ??
      (!parsed.success ? parsed.error.issues[0]?.message : undefined) ??
      "Valor inválido";
    setClientErrors((prev) => ({ ...prev, [field]: message }));
    return false;
  };

  // Selección EN VIVO: decide si se muestra/exige la talla, de qué categoría
  // salen sus opciones y la vista previa del SKU.
  const selectedProductId = useStore(form.store, (state) => state.values.producto);
  const selectedColorId = useStore(form.store, (state) => state.values.color);
  const selectedTallaId = useStore(form.store, (state) => state.values.talla);

  const selectedProduct = findProduct(selectedProductId);
  const requiresTalla = productRequiresTalla(selectedProduct);
  // `categoria_producto` es nullable en el modelo aunque la interfaz no lo
  // declare: sin categoría se piden todas las tallas.
  const {
    sizes: sizeOptions,
    isLoading: isLoadingSizes,
    isInitialError: isErrorSizes,
  } = useSizesByCategory({
    categoriaProductoId: selectedProduct?.categoria_producto ?? null,
    enabled: requiresTalla,
  });

  const skuPreview = buildSkuPreview({
    product: selectedProduct,
    color: colors.find((color) => color.id === selectedColorId),
    talla: requiresTalla ? sizeOptions.find((size) => size.id === selectedTallaId) : undefined,
  });

  // Producto oficial (sin `codigo`): el backend arma el SKU con las claves
  // Proscai del color y de la talla y responde 400 si falta alguna (EC-1057),
  // así que esas opciones se muestran deshabilitadas con el motivo.
  const requiresProscaiKeys = selectedProduct !== undefined && usesOfficialSku(selectedProduct);
  /** ¿Se ofrece deshabilitado este color o talla por no tener clave Proscai? */
  const lacksRequiredProscaiKey = (item: { cod_proscai?: string | null }): boolean =>
    requiresProscaiKeys && !hasProscaiKey(item);
  // Un PT sin talla elegida aún no tiene SKU completo que mostrar.
  const isSkuPreviewComplete = skuPreview !== null && (!requiresTalla || selectedTallaId >= 1);

  /** Cambiar de producto invalida la talla elegida (otra categoría u otro tipo). */
  const resetTalla = () => {
    form.setFieldValue("talla", 0);
    clearFieldErrors("talla");
  };

  /**
   * Confirmación del selector de producto. Reconfirmar el MISMO producto no
   * toca nada: ni la talla capturada ni los avisos.
   */
  const handleProductSelect = (product: ProductSelectorItem) => {
    if (product.id === form.state.values.producto) return;
    setPickedProduct(product);
    form.setFieldValue("producto", product.id);
    clearFieldErrors("producto");
    resetTalla();
    // Un color ya elegido sin clave Proscai no sirve para un producto oficial:
    // quedaría seleccionada una opción deshabilitada.
    if (usesOfficialSku(product)) {
      const color = colors.find((item) => item.id === form.state.values.color);
      if (color && !hasProscaiKey(color)) {
        form.setFieldValue("color", 0);
        clearFieldErrors("color");
      }
    }
  };

  /** Etiqueta del producto elegido: nombre y sus códigos (`productLabel`), o solo el nombre. */
  const getProductLabel = (productId: number): string | null => {
    if (productId <= 0) return null;
    const product = findProduct(productId);
    if (!product) return `#${productId}`;
    return productLabel(product.nombre, product.codigo, product.cod_proscai);
  };

  // `isSubmitting` cubre el hueco entre el click y el `isPending` de la
  // mutación: deshabilitar el envío en vuelo evita la doble alta por doble click.
  const isPending = isSubmitting || isCreating;

  const handleReset = () => {
    form.reset(defaultValues);
    setClientErrors({});
    setServerErrors({});
    setGeneralError(null);
  };

  /** Vuelve a un formulario vacío para capturar otra variante. */
  const startAnother = () => {
    handleReset();
    setCreatedVariant(null);
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    formRef,
    isPending,
    isLoadingColors,
    catalogsError,
    missingItems,
    /** Producto elegido resuelto (para fijarlo en el selector); `null` si ninguno. */
    selectedProduct: selectedProduct ?? null,
    colors,
    requiresTalla,
    sizeOptions,
    isLoadingSizes,
    isErrorSizes,
    skuPreview: isSkuPreviewComplete ? skuPreview : null,
    /** ¿El backend puede generar el SKU? Con `codigo` o, sin él, con `cod_proscai`. */
    selectedProductHasCode: selectedProduct !== undefined && canGenerateSku(selectedProduct),
    lacksRequiredProscaiKey,
    selectedProductId,
    createdVariant,
    generalError,
    getError,
    clearFieldErrors,
    validateField,
    handleProductSelect,
    getProductLabel,
    handleReset,
    startAnother,
    handleFormSubmit,
  };
}
