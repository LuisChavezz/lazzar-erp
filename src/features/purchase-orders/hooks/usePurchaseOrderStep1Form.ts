"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { useEffect, useMemo, useRef, type FormEvent } from "react";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import type {
  PurchaseOrderEncabezados,
  PurchaseOrderOnboardingData,
} from "../interfaces/purchase-order-onboarding.interface";
import {
  createPurchaseOrderEncabezadosSchema,
  type PurchaseOrderEncabezadosFormValues,
} from "../schemas/purchase-order-onboarding.schema";
import { onboardingMonedaCodigo } from "../utils/onboardingMonedaCodigo";
import { useValidWorkspaceBranchId } from "@/src/features/workspace/hooks/useValidWorkspaceBranchId";
import { DEFAULT_TIPO_COMPRA } from "../constants/purchaseOrderTipoCompra";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { almacenesDeSucursal, almacenUnicoDeSucursal } from "../utils/purchaseOrderDelivery";
import { useRememberedWarehouse } from "@/src/features/warehouses/hooks/useRememberedWarehouse";
import { resolveWarehouseDefault } from "@/src/features/warehouses/utils/lastWarehouseStorage";
import { findLocalCurrencyId } from "@/src/features/currency/utils/currencyLookup";
import { useLateFieldDefault } from "@/src/hooks/useLateFieldDefault";

interface UsePurchaseOrderStep1FormParams {
  onboardingData: PurchaseOrderOnboardingData;
  /**
   * Encabezado ya capturado en una visita previa al Step 1 (p. ej. tras pulsar
   * "Volver" desde el Step 2). Cuando existe, siembra los valores por defecto
   * para que lo capturado sobreviva el viaje de ida y vuelta entre pasos.
   */
  initialValues?: PurchaseOrderEncabezados;
  /**
   * Errores por campo con los que el backend rechazó el alta (el POST ocurre
   * en el Step 2, que regresa aquí para mostrarlos bajo su campo).
   */
  initialServerErrors?: PurchaseOrderHeaderFieldErrors;
  /** Called when the form is validated and submitted. Receives the captured encabezados data. */
  onSuccess: (data: PurchaseOrderEncabezados) => void;
}

/**
 * Dot-separated path for each leaf field inside `orden_compra`.
 * Used for error lookup and form.Field `name` prop.
 */
export type Step1FieldPath =
  | "orden_compra.sucursal"
  | "orden_compra.almacen"
  | "orden_compra.proveedor"
  | "orden_compra.moneda"
  | "orden_compra.fecha_vencimiento"
  | "orden_compra.referencia"
  | "orden_compra.observaciones"
  | "orden_compra.tipo_compra"
  | "orden_compra.pedidos"
  | "orden_compra.tipo_cambio";

type Step1ErrorMap = Partial<Record<Step1FieldPath, string>>;

/**
 * Sucursal que una orden NUEVA trae preseleccionada: la del workspace, si el
 * catálogo la trae, o `0` ("Seleccionar sucursal…"). El catálogo sale de la
 * empresa del usuario en el backend, no de la del workspace, así que la
 * sucursal del workspace puede no estar en él.
 */
const findDefaultSucursalId = (
  onboardingData: PurchaseOrderOnboardingData,
  workspaceBranchId: number | null,
): number =>
  onboardingData.catalogos.sucursales.find((s) => s.id_sucursal === workspaceBranchId)
    ?.id_sucursal ?? 0;

export function usePurchaseOrderStep1Form({
  onboardingData,
  initialValues,
  initialServerErrors,
  onSuccess,
}: UsePurchaseOrderStep1FormParams) {
  // Los del backend llegan con el nombre plano del campo; aquí viven anidados.
  // El hook solo los lee al montar.
  const initialStep1ServerErrors: Step1ErrorMap = Object.fromEntries(
    Object.entries(initialServerErrors ?? {}).map(([field, message]) => [
      `orden_compra.${field}`,
      message,
    ]),
  );
  const {
    getError,
    clearFieldErrors,
    setClientFieldError,
    clearClientFieldError,
    replaceClientErrors,
    clearServerErrors,
  } = useFormFieldErrors<Step1FieldPath>(initialStep1ServerErrors);

  // ── Default values ──────────────────────────────────────────────────────
  // Si ya hay un encabezado capturado (regreso desde el Step 2), se siembra
  // desde él para no perder lo capturado; en la primera visita, en blanco
  // salvo la sucursal, que arranca en la del workspace, y la moneda, en MXN
  // (ambas siguen siendo editables). Sin sucursal válida queda vacía y el schema no deja avanzar
  // hasta elegir una. Si la lista de sucursales termina de cargar después de
  // montar, la coloca el efecto de más abajo.
  // `fecha_vencimiento` validada es `null` cuando no hay fecha; el input la
  // necesita como `""`.
  const { branchId: workspaceBranchId } = useValidWorkspaceBranchId();
  // Código de la moneda elegida: decide si se pide el tipo de cambio.
  const monedaCodigoDe = (monedaId: number) => onboardingMonedaCodigo(onboardingData, monedaId);
  const schema = createPurchaseOrderEncabezadosSchema(monedaCodigoDe);
  const defaultValues = useMemo<PurchaseOrderEncabezadosFormValues>(
    () =>
      initialValues
        ? {
            orden_compra: {
              ...initialValues.orden_compra,
              fecha_vencimiento: initialValues.orden_compra.fecha_vencimiento ?? "",
              // En MXN no se guardó (no viaja): vuelve vacío.
              tipo_cambio: initialValues.orden_compra.tipo_cambio ?? "",
            },
          }
        : {
            orden_compra: {
              sucursal: findDefaultSucursalId(onboardingData, workspaceBranchId),
              almacen: 0,
              proveedor: 0,
              // MXN preseleccionada (EC-1069), editable; elegir proveedor la
              // cambia a la suya (EC-689).
              moneda: findLocalCurrencyId(onboardingData.catalogos.monedas) ?? 0,
              fecha_vencimiento: "",
              referencia: "",
              observaciones: "",
              tipo_compra: DEFAULT_TIPO_COMPRA,
              pedidos: [],
              tipo_cambio: "",
            },
          },
    [initialValues, onboardingData, workspaceBranchId],
  );

  // ── Selector options derived from onboarding data ───────────────────────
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

  const proveedorOptions = useMemo(
    () => [
      { value: 0, label: "Seleccionar proveedor…" },
      ...onboardingData.busqueda.proveedores.map((p) => ({
        value: p.id,
        label: `${p.codigo} — ${p.nombre}`,
      })),
    ],
    [onboardingData],
  );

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

  // ── Error helpers ───────────────────────────────────────────────────────

  /** Coerces a select/input string to number for numeric fields. */
  const coerceNumeric = (
    path: Step1FieldPath,
    raw: string,
  ): string | number => {
    const numericPaths: Step1FieldPath[] = [
      "orden_compra.sucursal",
      "orden_compra.proveedor",
      "orden_compra.moneda",
    ];
    if (numericPaths.includes(path)) {
      const n = Number(raw);
      return Number.isNaN(n) ? 0 : n;
    }
    return raw;
  };

  // ── Form definition ────────────────────────────────────────────────────

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      clearServerErrors();

      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        const nextErrors: Step1ErrorMap = {};
        parsed.error.issues.forEach((issue) => {
          const path = issue.path.join(".") as Step1FieldPath;
          if (!nextErrors[path]) {
            nextErrors[path] = issue.message;
          }
        });
        replaceClientErrors(nextErrors);
        return;
      }

      // Pass validated data to the step manager and advance.
      onSuccess(parsed.data);
    },
  });

  // ── Field-level validation on blur ─────────────────────────────────────

  const validateField = (path: Step1FieldPath) => {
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

    // No error for this field — clear it.
    clearClientFieldError(path);
    return true;
  };

  // ── Sucursal del workspace que llega tarde ─────────────────────────────
  // Si la lista de sucursales resuelve después de montar y el usuario ya tocó
  // otros campos, `useForm` no re-siembra los valores por defecto. Se coloca la
  // sucursal del workspace solo si el campo sigue en `0` (nadie eligió una):
  // nunca pisa una elección del usuario ni lo capturado antes de "Volver".
  // Una sola vez por sucursal: si el usuario vuelve a "Seleccionar sucursal…"
  // a propósito, no se le impone otra vez.
  const lateDefaultSucursalId = initialValues
    ? 0
    : findDefaultSucursalId(onboardingData, workspaceBranchId);
  const appliedDefaultSucursalIdRef = useRef(0);
  useEffect(() => {
    if (!lateDefaultSucursalId) return;
    if (appliedDefaultSucursalIdRef.current === lateDefaultSucursalId) return;
    appliedDefaultSucursalIdRef.current = lateDefaultSucursalId;
    if (form.getFieldValue("orden_compra.sucursal") !== 0) return;
    form.setFieldValue("orden_compra.sucursal", lateDefaultSucursalId, {
      dontUpdateMeta: true,
    });
    clearClientFieldError("orden_compra.sucursal");
  }, [lateDefaultSucursalId, form, clearClientFieldError]);

  // ── Almacén preseleccionado (EC-1069) ──────────────────────────────────
  // El último almacén usado en una OC de la sucursal ELEGIDA, si sigue entre
  // los que ofrece el select (los suyos); si no, el único de esa sucursal.
  // Editable: solo se coloca con el campo vacío y nunca pisa una elección del
  // usuario ni lo capturado antes de "Volver". Al cambiar de sucursal el
  // select deja el almacén en `0` y se vuelve a decidir para la nueva.
  const sucursalElegida = useStore(form.store, (state) => state.values.orden_compra.sucursal);
  const { remembered: almacenRecordado } = useRememberedWarehouse(
    "purchase-order",
    sucursalElegida || null,
  );
  useLateFieldDefault({
    defaultValue: resolveWarehouseDefault(
      almacenRecordado,
      almacenesDeSucursal(onboardingData.catalogos.almacenes, sucursalElegida).map(
        (almacen) => almacen.id_almacen,
      ),
      almacenUnicoDeSucursal(onboardingData.catalogos.almacenes, sucursalElegida),
    ),
    empty: 0,
    read: () => form.getFieldValue("orden_compra.almacen"),
    write: (id) => {
      form.setFieldValue("orden_compra.almacen", id, { dontUpdateMeta: true });
      clearClientFieldError("orden_compra.almacen");
    },
  });

  // ── Form submit handler ────────────────────────────────────────────────

  const handleFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    void form.handleSubmit();
  };

  return {
    form,
    isPending: false,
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
