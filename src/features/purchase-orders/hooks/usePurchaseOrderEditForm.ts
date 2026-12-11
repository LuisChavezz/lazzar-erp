"use client";

import { useForm } from "@tanstack/react-form";
import { useMemo, type FormEvent } from "react";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import type { PurchaseOrderOnboardingData } from "../interfaces/purchase-order-onboarding.interface";
import type { PurchaseOrder } from "../interfaces/purchase-order.interface";
import {
  createPurchaseOrderEditSchema,
  type PurchaseOrderEditFormValues,
  type PurchaseOrderEditHeader,
} from "../schemas/purchase-order-edit.schema";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { onboardingMonedaCodigo } from "../utils/onboardingMonedaCodigo";

interface UsePurchaseOrderEditFormParams {
  /**
   * Orden existente que se está editando, leída FRESCA del detalle (no la fila
   * del listado, que puede estar vieja). Sus campos pre-pueblan el formulario y
   * su `fecha_vencimiento` es la "guardada" contra la que se compara la regla.
   */
  initialData: PurchaseOrder;
  /**
   * Encabezado ya capturado en una visita previa al Step 1 (p. ej. tras pulsar
   * "Volver" desde el Step 2). Cuando existe, tiene prioridad sobre
   * `initialData` para sembrar los valores por defecto, de modo que los cambios
   * del usuario sobreviven el viaje de ida y vuelta entre pasos.
   */
  initialHeader?: PurchaseOrderEditHeader;
  onboardingData: PurchaseOrderOnboardingData;
  /**
   * Errores por campo con los que el backend rechazó el PUT (se envía en el
   * Step 2, que regresa aquí para mostrarlos bajo su campo).
   */
  initialServerErrors?: PurchaseOrderHeaderFieldErrors;
  /** Llamado cuando el formulario es válido. Recibe los campos del encabezado. */
  onSuccess: (header: PurchaseOrderEditHeader) => void;
}

/**
 * Rutas de campo (planas) del formulario de edición.
 * A diferencia del Step 1 de creación, no se anidan bajo `orden_compra`.
 */
export type EditFieldPath =
  | "sucursal"
  | "almacen"
  | "proveedor"
  | "moneda"
  | "fecha_vencimiento"
  | "referencia"
  | "observaciones"
  | "tipo_compra"
  | "pedidos"
  | "tipo_cambio";

type EditErrorMap = Partial<Record<EditFieldPath, string>>;

/** Normaliza una fecha del API (ISO o `YYYY-MM-DD`) al formato de `<input type="date">`. */
const toDateInputValue = (value: string | null | undefined): string =>
  value ? value.slice(0, 10) : "";

export function usePurchaseOrderEditForm({
  initialData,
  initialHeader,
  onboardingData,
  initialServerErrors,
  onSuccess,
}: UsePurchaseOrderEditFormParams) {
  const {
    getError,
    clearFieldErrors,
    setClientFieldError,
    clearClientFieldError,
    replaceClientErrors,
    clearServerErrors,
  } = useFormFieldErrors<EditFieldPath>(initialServerErrors);

  // Fecha de generación de la orden (`fecha_oc`, solo lectura): piso de la
  // fecha de vencimiento, que no se exige sobre la fecha ya guardada.
  const fechaGeneracion = toDateInputValue(initialData.fecha_oc);
  // Código de la moneda elegida: decide si se pide el tipo de cambio. La de la
  // orden puede no estar en el catálogo (inactiva): entonces vale la suya.
  const monedaCodigoDe = (monedaId: number) =>
    onboardingMonedaCodigo(onboardingData, monedaId) ??
    (monedaId === initialData.moneda ? initialData.moneda_codigo : null);
  const schema = createPurchaseOrderEditSchema(
    fechaGeneracion,
    toDateInputValue(initialData.fecha_vencimiento),
    monedaCodigoDe,
  );

  // ── Default values ──────────────────────────────────────────────────────
  // Si ya hay un encabezado capturado (regreso desde el Step 2), se siembra
  // desde él para no perder los cambios; en la primera visita, desde la orden.
  // `fecha_vencimiento` validada es `null` cuando no hay fecha; el input la
  // necesita como `""`.
  const defaultValues = useMemo<PurchaseOrderEditFormValues>(() => {
    if (initialHeader) {
      return {
        ...initialHeader,
        fecha_vencimiento: initialHeader.fecha_vencimiento ?? "",
        // En MXN no se guardó (no viaja): vuelve vacío.
        tipo_cambio: initialHeader.tipo_cambio ?? "",
      };
    }
    return {
      sucursal: initialData.sucursal,
      // `0` = sin almacén (órdenes anteriores a EC-796).
      almacen: initialData.almacen ?? 0,
      proveedor: initialData.proveedor,
      moneda: initialData.moneda,
      fecha_vencimiento: toDateInputValue(initialData.fecha_vencimiento),
      referencia: initialData.referencia ?? "",
      observaciones: initialData.observaciones ?? "",
      tipo_compra: initialData.tipo_compra,
      // Copia: el formulario no debe mutar el arreglo de la orden.
      pedidos: [...initialData.pedidos],
      // `null` en MXN y en órdenes en otra moneda anteriores a #809: vacío, y
      // fuera de MXN el schema no deja continuar hasta capturarlo.
      tipo_cambio: initialData.tipo_cambio ?? "",
    };
  }, [initialData, initialHeader]);

  // ── Opciones de selectores derivadas de los datos de onboarding ─────────
  const sucursalOptions = useMemo(
    () => [
      { value: 0, label: "Seleccionar sucursal…" },
      ...onboardingData.catalogos.sucursales.map((s) => ({
        value: s.id_sucursal,
        label: `${s.codigo} — ${s.nombre}`,
      })),
    ],
    [onboardingData],
  );

  const proveedorOptions = useMemo(() => {
    const options = [
      { value: 0, label: "Seleccionar proveedor…" },
      ...onboardingData.busqueda.proveedores.map((p) => ({
        value: p.id,
        label: `${p.codigo} — ${p.nombre}`,
      })),
    ];
    // La lista de proveedores proviene del bucket de búsqueda (no del catálogo
    // completo), por lo que puede no incluir al proveedor actual de la orden.
    // Se inyecta una opción de respaldo con el nombre ya disponible en la orden
    // para que el select muestre el valor real en lugar del placeholder.
    const hasCurrent = onboardingData.busqueda.proveedores.some(
      (p) => p.id === initialData.proveedor,
    );
    if (!hasCurrent && initialData.proveedor) {
      options.push({
        value: initialData.proveedor,
        // `proveedor_nombre` puede ser `null` (FK `SET_NULL`); el respaldo evita
        // una opción sin etiqueta. En la práctica no se da junto a un
        // `proveedor` truthy, pero el tipo lo permite.
        label: initialData.proveedor_nombre ?? `Proveedor #${initialData.proveedor}`,
      });
    }
    return options;
  }, [onboardingData, initialData]);

  const monedaOptions = useMemo(
    () => [
      { value: 0, label: "Seleccionar moneda…" },
      ...onboardingData.catalogos.monedas.map((m) => ({
        value: m.id,
        label: `${m.codigo_iso} — ${m.nombre}`,
      })),
    ],
    [onboardingData],
  );

  // ── Helpers de error ────────────────────────────────────────────────────

  /** Coacciona el valor de un select/input a número para los campos numéricos. */
  const coerceNumeric = (path: EditFieldPath, raw: string): string | number => {
    const numericPaths: EditFieldPath[] = ["sucursal", "proveedor", "moneda"];
    if (numericPaths.includes(path)) {
      const n = Number(raw);
      return Number.isNaN(n) ? 0 : n;
    }
    return raw;
  };

  // ── Definición del formulario ───────────────────────────────────────────

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      clearServerErrors();

      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: EditErrorMap = {};
        parsed.error.issues.forEach((issue) => {
          const path = issue.path.join(".") as EditFieldPath;
          if (!nextErrors[path]) {
            nextErrors[path] = issue.message;
          }
        });
        replaceClientErrors(nextErrors);
        return;
      }

      // El output validado son los campos del encabezado; los detalles se
      // agregan después, en el Step 2, al armar el body completo del PUT.
      onSuccess(parsed.data);
    },
  });

  // ── Validación a nivel de campo (on blur) ───────────────────────────────

  const validateField = (path: EditFieldPath) => {
    const fullValues = form.state.values;
    const parsed = schema.safeParse(fullValues);

    if (parsed.success) {
      clearClientFieldError(path);
      return true;
    }

    const matchingIssue = parsed.error.issues.find(
      (issue) => issue.path.join(".") === path,
    );

    if (matchingIssue) {
      setClientFieldError(path, matchingIssue.message);
      return false;
    }

    clearClientFieldError(path);
    return true;
  };

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    fechaGeneracion,
    handleFormSubmit,
    sucursalOptions,
    proveedorOptions,
    monedaOptions,
    monedaCodigoDe,
    getError,
    clearFieldErrors,
    validateField,
    coerceNumeric,
  };
}
