"use client";

import { useForm } from "@tanstack/react-form";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { FormFieldError } from "@/src/utils/getFieldError";
import { useWarehouses } from "@/src/features/warehouses/hooks/useWarehouses";
import { useBranchWarehouseDefault } from "@/src/features/warehouses/hooks/useBranchWarehouseDefault";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";
import { useActiveLocationsTotal } from "@/src/features/locations/hooks/useActiveLocations";
import { useProductVariantSelectorTotal } from "@/src/features/product-variants/hooks/useProductVariantSelector";
import { getStockItems } from "@/src/features/stock/services/actions";
import { STOCK_ITEMS_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { useCreateStockMovement, parseStockMovementPedidoError } from "./useCreateStockMovement";
import {
  StockMovementFormSchema,
  type StockMovementFormValues,
} from "../schemas/stock-movement.schema";

type StockMovementField = keyof StockMovementFormValues;

const movimientoTypeOptions: { value: string; label: string }[] = [
  { value: "ENTRADA", label: "Entrada" },
  { value: "SALIDA", label: "Salida" },
  { value: "AJUSTE", label: "Ajuste" },
];

export function useStockMovementForm({ onSuccess }: { onSuccess?: () => void } = {}) {
  // ─── Catálogos ──────────────────────────────────────────────────────────
  const {
    data: warehouses = [],
    isLoading: isLoadingWarehouses,
    isInitialError: isErrorWarehouses,
  } = useWarehouses();
  // Solo cuántas ubicaciones activas hay (una fila), para el aviso de
  // prerrequisitos: las de cada almacén se piden al elegirlo
  // (`useActiveLocationOptions` en `StockMovementForm`).
  const {
    data: activeLocationsTotal,
    isLoading: isLoadingLocations,
    isInitialError: isErrorLocations,
  } = useActiveLocationsTotal();
  // La variante se busca en el servidor (`ProductVariantSearchDropdown`, selector
  // ligero de variantes activas, EC-886): aquí no se descarga el catálogo. Solo
  // se pregunta si hay alguna (una fila), para el aviso de prerrequisitos.
  const {
    total: variantTotal,
    isLoading: isLoadingVariants,
    isInitialError: isErrorVariants,
  } = useProductVariantSelectorTotal();

  const isLoadingFormData = isLoadingWarehouses || isLoadingLocations || isLoadingVariants;
  // Si un catálogo NUNCA cargó, su lista vacía no es un catálogo vacío: se
  // expone para que el diálogo muestre un error explícito en vez de la pantalla
  // de prerrequisitos. Un refetch fallido con el catálogo ya cargado no cuenta
  // (conserva el formulario y avisa por toast). Mismo criterio que
  // `useStockTransferForm`.
  const isErrorFormData = isErrorWarehouses || isErrorLocations || isErrorVariants;

  // ─── Estados de UI ──────────────────────────────────────────────────────
  const [errors, setErrors] = useState<Partial<Record<StockMovementField, string>>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetCounter, setResetCounter] = useState(0);

  // ─── Helpers de errores ─────────────────────────────────────────────────
  const getError = (field: StockMovementField): FormFieldError | undefined => {
    const message = errors[field];
    return message ? { message } : undefined;
  };

  const clearFieldError = (field: StockMovementField) => {
    setErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // ─── Pedido vinculado (opcional) ────────────────────────────────────────
  // El pedido NO es un campo del formulario: se elige en un diálogo aparte y
  // solo se envía al backend si el usuario lo vincula explícitamente.
  const [selectedPedido, setSelectedPedido] = useState<{ id: number; label: string } | null>(null);
  // Error específico del pedido (p. ej. `400 { pedido: "Pedido no encontrado." }`).
  // Se muestra en línea junto al selector, no como error de un campo del form.
  const [pedidoError, setPedidoError] = useState<string | null>(null);

  // Ref para evitar doble envío mientras se procesa la mutación.
  const submitInFlight = useRef(false);

  // ─── Stock Check ────────────────────────────────────────────────────────
  const [stockCheckParams, setStockCheckParams] = useState<{
    almacen_id: number;
    producto_variante_id: number;
  } | null>(null);

  const { data: stockCheckResult, isFetching: isCheckingStock } = useQuery({
    queryKey: [...STOCK_ITEMS_QUERY_KEY, "check", stockCheckParams],
    queryFn: () => getStockItems(stockCheckParams ?? undefined),
    enabled: stockCheckParams !== null,
    staleTime: 0,
    gcTime: 0,
  });

  /** Stock disponible para el almacén + variante seleccionados. */
  const availableStock = stockCheckResult?.[0]?.stock ?? null;

  /** Limpia el resultado de la consulta de existencias. */
  const resetStockCheck = () => {
    setStockCheckParams(null);
  };

  // ─── Opciones derivadas ─────────────────────────────────────────────────

  /** Almacenes activos como opciones del select. */
  const warehouseOptions = useMemo(
    () =>
      warehouses
        .filter((w) => w.estatus === "ACTIVO")
        .map((w) => ({
          value: w.id_almacen,
          label: `${w.codigo} - ${w.nombre}`,
        })),
    [warehouses],
  );

  // ─── Prerrequisitos ─────────────────────────────────────────────────────
  const missingItems = useMemo(() => {
    const items: string[] = [];
    if (warehouseOptions.length === 0) items.push("Almacenes activos");
    if (activeLocationsTotal === 0) items.push("Ubicaciones activas");
    if (variantTotal === 0) items.push("Variantes de producto");
    return items;
  }, [warehouseOptions.length, activeLocationsTotal, variantTotal]);

  // ─── Selección de pedido ────────────────────────────────────────────────
  const handleSelectPedido = (pedido: { id: number; label: string }) => {
    setSelectedPedido(pedido);
    setPedidoError(null); // Nueva selección invalida cualquier error previo.
  };

  const handleRemovePedido = () => {
    setSelectedPedido(null);
    setPedidoError(null);
  };

  // ─── Mutación ───────────────────────────────────────────────────────────
  // Los errores del 400 ya llegan traducidos a campos del formulario
  // (`parseStockMovementError`): el renglón, la ubicación y el almacén del
  // backend se pintan junto a su campo.
  const setServerFieldErrors = (fieldErrors: Partial<Record<StockMovementField, string>>) => {
    setErrors((prev) => ({ ...prev, ...fieldErrors }));
  };
  const { mutateAsync: createMovement, isPending: isCreating } = useCreateStockMovement(setServerFieldErrors);

  // ─── Valores iniciales ──────────────────────────────────────────────────
  const defaultValues = useMemo<StockMovementFormValues>(
    () => ({
      tipo_movimiento: "ENTRADA",
      almacen_origen_id: 0,
      ubicacion_origen_id: 0,
      origen_item: "VARIANTE",
      producto_variante_id: 0,
      sku_muestra: "",
      cantidad: 0,
      observaciones: "",
    }),
    [],
  );

  // ─── Validación ─────────────────────────────────────────────────────────
  const validateForm = (values: StockMovementFormValues) => {
    const parsed = StockMovementFormSchema.safeParse(values);
    if (parsed.success) {
      setErrors({});
    } else {
      const nextErrors: Partial<Record<StockMovementField, string>> = {};
      parsed.error.issues.forEach((issue) => {
        const field = issue.path[0] as StockMovementField;
        if (!field || nextErrors[field]) return;
        nextErrors[field] = issue.message;
      });
      setErrors(nextErrors);
      return false;
    }

    // Validación extra: SALIDA no puede exceder el stock consultado.
    if (
      values.tipo_movimiento === "SALIDA" &&
      availableStock !== null &&
      values.cantidad > availableStock
    ) {
      setErrors((prev) => ({
        ...prev,
        cantidad: `El stock disponible es ${availableStock}. No puedes mover más de esa cantidad.`,
      }));
      return false;
    }

    return true;
  };

  // ─── Almacén preseleccionado (EC-1069) ──────────────────────────────────
  // El único almacén activo de la sucursal del workspace, si lo hay. Es solo
  // una preselección: editable, y nunca pisa una elección del usuario. Tras un
  // movimiento registrado o "Limpiar" el formulario vuelve a arrancar con él.
  // Primero el último almacén usado en esta pantalla, si sigue activo en la
  // sucursal (EC-1069).
  const { defaultId: branchWarehouseId, remember: rememberWarehouse } =
    useBranchWarehouseDefault("stock-movement");
  const resetValues = (almacen: number | null = branchWarehouseId): StockMovementFormValues => ({
    ...defaultValues,
    almacen_origen_id: almacen ?? 0,
  });

  // ─── Formulario ─────────────────────────────────────────────────────────
  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      // Validar primero — si falla, no se entra en estado de carga.
      if (!validateForm(value)) return;

      // Prevenir doble envío.
      if (submitInFlight.current) return;
      submitInFlight.current = true;
      setIsSubmitting(true);

      // Limpiar error de pedido de un intento anterior antes de reintentar.
      setPedidoError(null);

      try {
        const operationType = value.tipo_movimiento;
        const observaciones = value.observaciones?.trim();

        await createMovement({
          operationType,
          data: {
            almacen: value.almacen_origen_id,
            items: [
              value.origen_item === "MUESTRA"
                ? {
                    sku_muestra: value.sku_muestra.trim(),
                    cantidad: value.cantidad.toFixed(4),
                    ubicacion: value.ubicacion_origen_id,
                  }
                : {
                    producto_variante: value.producto_variante_id,
                    cantidad: value.cantidad.toFixed(4),
                    ubicacion: value.ubicacion_origen_id,
                  },
            ],
            // Solo se incluyen cuando tienen valor — nunca se envía cadena vacía,
            // ni `pedido: null`/`0` como marcador (el backend lo rechazaría).
            ...(observaciones ? { observaciones } : {}),
            ...(selectedPedido ? { pedido: selectedPedido.id } : {}),
          },
        });

        // Se recuerda solo tras un movimiento registrado.
        form.reset(resetValues(rememberWarehouse(value.almacen_origen_id)));
        setErrors({});
        setSelectedPedido(null);
        setPedidoError(null);
        onSuccess?.();
      } catch (error) {
        // Los errores de campo del formulario ya se manejaron en onError de la
        // mutación (toast + errores de campo). El pedido no es un campo del
        // formulario, así que su error se obtiene aparte del error crudo.
        const pedido = parseStockMovementPedidoError(error);
        if (pedido) setPedidoError(pedido.message);
        return;
      } finally {
        setIsSubmitting(false);
        submitInFlight.current = false;
      }
    },
  });

  const handleCheckStock = () => {
    const almacenId = form.getFieldValue("almacen_origen_id");
    const varianteId = form.getFieldValue("producto_variante_id");

    if (almacenId < 1 || varianteId < 1) return;

    setStockCheckParams({ almacen_id: almacenId, producto_variante_id: varianteId });
    // Limpiar error previo de stock al consultar de nuevo.
    clearFieldError("cantidad");
  };

  const isPending = isSubmitting || isCreating;

  // El almacén llega cuando cargan la sucursal y los almacenes: se coloca con
  // el campo vacío, una vez, sin pisar una elección del usuario.
  useLateFieldDefault({
    defaultValue: branchWarehouseId,
    empty: 0,
    read: () => form.getFieldValue("almacen_origen_id"),
    write: (id) => form.setFieldValue("almacen_origen_id", id, { dontUpdateMeta: true }),
  });

  // ─── Submit handler ─────────────────────────────────────────────────────
  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  // ─── Reset ──────────────────────────────────────────────────────────────
  const handleReset = () => {
    form.reset(resetValues());
    setErrors({});
    setSelectedPedido(null);
    setPedidoError(null);
    setResetCounter((prev) => prev + 1);
  };

  return {
    form,
    isPending,
    isLoadingFormData,
    isErrorFormData,
    missingItems,
    warehouseOptions,
    movimientoTypeOptions,
    stockCheckResult,
    availableStock,
    isCheckingStock,
    handleCheckStock,
    resetStockCheck,
    resetCounter,
    getError,
    clearFieldError,
    handleFormSubmit,
    handleReset,
    // Pedido vinculado
    selectedPedido,
    pedidoError,
    handleSelectPedido,
    handleRemovePedido,
  };
}
