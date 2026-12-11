"use client";

import { FormInput } from "@/src/components/FormInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormSubmitButton } from "@/src/components/FormButtons";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import type { PurchaseOrderEncabezados, PurchaseOrderOnboardingData } from "../interfaces/purchase-order-onboarding.interface";
import { usePurchaseOrderOnboardingData } from "../hooks/usePurchaseOrderOnboardingData";
import { usePurchaseOrderStep1Form } from "../hooks/usePurchaseOrderStep1Form";
import { TIPO_COMPRA_OPTIONS } from "../constants/purchaseOrderTipoCompra";
import type { TipoCompra } from "../interfaces/purchase-order.interface";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { PurchaseOrderPedidosField } from "./PurchaseOrderPedidosField";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { useTipoCompraChange } from "../hooks/useTipoCompraChange";
import { useProveedorMonedaChange } from "../hooks/useProveedorMonedaChange";
import { onboardingLoadErrorMessage } from "../utils/onboardingLoadError";
import type { PedidoSelectionMemory } from "../hooks/usePedidoSelectionMemory";
import { almacenTrasCambioDeSucursal } from "../utils/purchaseOrderDelivery";
import { PurchaseOrderAlmacenField } from "./PurchaseOrderAlmacenField";
import { PurchaseOrderTipoCambioField } from "./PurchaseOrderTipoCambioField";

export function PurchaseOrderOnboardingStep1({
  initialValues,
  initialServerErrors,
  lineCount,
  pricedLineCount,
  onClearLines,
  pedidoSelection,
  onSuccess,
}: {
  /** Encabezado capturado previamente; preserva lo escrito al volver desde el Step 2. */
  initialValues?: PurchaseOrderEncabezados;
  /** Errores por campo con los que el backend rechazó el alta (ver el step manager). */
  initialServerErrors?: PurchaseOrderHeaderFieldErrors;
  /** Renglones capturados en el Step 2: cambiar el tipo de compra los descarta. */
  lineCount: number;
  /** Renglones del Step 2 con precio: cambiar la moneda con el proveedor se confirma. */
  pricedLineCount: number;
  /** Descarta los renglones (tras confirmar el cambio de tipo de compra). */
  onClearLines: () => void;
  /** Folio y cliente de los pedidos marcados; vive en el step manager (ver `usePedidoSelectionMemory`). */
  pedidoSelection: PedidoSelectionMemory;
  onSuccess?: (data: PurchaseOrderEncabezados) => void;
}) {
  const { onboardingData, isLoading, isInitialError: isError, error } =
    usePurchaseOrderOnboardingData();

  // ── Loading ──────────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-600" />
        <span className="ml-3 text-sm text-slate-500">
          Cargando datos de onboarding...
        </span>
      </div>
    );
  }

  // ── Error ────────────────────────────────────────────────────────────────
  if (isError) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          Error al cargar datos de onboarding
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          {onboardingLoadErrorMessage(error)}
        </p>
      </div>
    );
  }

  // Safety check — data must be available after loading and error are ruled out.
  if (!onboardingData) {
    return null;
  }

  // Defer to the actual form once data is available.
  return (
    <Step1Form
      onboardingData={onboardingData}
      initialValues={initialValues}
      initialServerErrors={initialServerErrors}
      lineCount={lineCount}
      pricedLineCount={pricedLineCount}
      onClearLines={onClearLines}
      pedidoSelection={pedidoSelection}
      onSuccess={onSuccess}
    />
  );
}

// ─── Inner form component (only rendered when data is ready) ──────────────

interface Step1FormProps {
  onboardingData: PurchaseOrderOnboardingData;
  initialValues?: PurchaseOrderEncabezados;
  initialServerErrors?: PurchaseOrderHeaderFieldErrors;
  lineCount: number;
  pricedLineCount: number;
  onClearLines: () => void;
  pedidoSelection: PedidoSelectionMemory;
  onSuccess?: (data: PurchaseOrderEncabezados) => void;
}

function Step1Form({
  onboardingData,
  initialValues,
  initialServerErrors,
  lineCount,
  pricedLineCount,
  onClearLines,
  pedidoSelection,
  onSuccess,
}: Step1FormProps) {
  const {
    form,
    isPending,
    handleFormSubmit,
    sucursalOptions,
    proveedorOptions,
    monedaOptions,
    monedaCodigoDe,
    getError,
    clearFieldErrors,
    validateField,
    coerceNumeric,
  } = usePurchaseOrderStep1Form({
    onboardingData,
    initialValues,
    initialServerErrors,
    onSuccess: onSuccess ?? (() => {}),
  });

  const { requestChange: requestTipoCompraChange, confirmDialogProps } = useTipoCompraChange({
    lineCount,
    onClearLines,
    applyChange: (nextTipo) => {
      form.setFieldValue("orden_compra.tipo_compra", nextTipo);
      clearFieldErrors("orden_compra.tipo_compra");
      // Solo el producto terminado se liga a pedidos: al cambiar a
      // materia prima se sueltan los ya elegidos para no enviarlos.
      if (nextTipo !== "PT") {
        form.setFieldValue("orden_compra.pedidos", []);
        clearFieldErrors("orden_compra.pedidos");
      }
    },
  });

  const { requestChange: requestProveedorChange, confirmDialogProps: proveedorConfirmDialogProps } =
    useProveedorMonedaChange({
      onboardingData,
      pricedLineCount,
      applyChange: (nextProveedor, nextMoneda) => {
        form.setFieldValue("orden_compra.proveedor", nextProveedor);
        clearFieldErrors("orden_compra.proveedor");
        if (nextMoneda !== null) {
          form.setFieldValue("orden_compra.moneda", nextMoneda);
          clearFieldErrors("orden_compra.moneda");
          // El tipo de cambio pedido (o no) depende de la moneda nueva.
          clearFieldErrors("orden_compra.tipo_cambio");
        }
      },
    });

  return (
    <form onSubmit={handleFormSubmit} className="space-y-4">
      <ConfirmDialog {...confirmDialogProps} />
      <ConfirmDialog {...proveedorConfirmDialogProps} />
      <fieldset
        disabled={isPending}
        className={`grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 transition-opacity duration-200 ${isPending ? "opacity-60" : ""}`}
      >
        {/* ── Sucursal ─────────────────────────────────────────────────── */}
        <form.Field name="orden_compra.sucursal">
          {(field) => (
            <FormSelect
              label="Sucursal"
              className={COMPACT_FIELD_CLS}
              name={field.name}
              value={field.state.value}
              options={sucursalOptions}
              onChange={(event) => {
                const nextValue = coerceNumeric(
                  "orden_compra.sucursal",
                  event.target.value,
                ) as number;
                // El almacén destino es de UNA sucursal: al cambiarla se suelta
                // aquí (no en un efecto, mismo criterio que el tipo de compra),
                // para no enviar un almacén de la sucursal anterior.
                if (nextValue !== field.state.value) {
                  form.setFieldValue("orden_compra.almacen", almacenTrasCambioDeSucursal(nextValue));
                  clearFieldErrors("orden_compra.almacen");
                }
                field.handleChange(nextValue);
                clearFieldErrors("orden_compra.sucursal");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("orden_compra.sucursal");
              }}
              error={getError("orden_compra.sucursal")}
            />
          )}
        </form.Field>

        {/* ── Almacén destino + dirección de entrega (EC-796) ──────────────
            A qué almacén entra lo que se reciba contra la orden (solo los de
            la sucursal elegida) y a dónde envía el proveedor. */}
        <form.Subscribe selector={(state) => state.values.orden_compra.sucursal}>
          {(sucursalId) => (
            <form.Field name="orden_compra.almacen">
              {(field) => (
                <PurchaseOrderAlmacenField
                  name={field.name}
                  sucursalId={sucursalId}
                  value={field.state.value}
                  onChange={(next) => {
                    field.handleChange(next);
                    clearFieldErrors("orden_compra.almacen");
                  }}
                  onBlur={() => {
                    field.handleBlur();
                    validateField("orden_compra.almacen");
                  }}
                  error={getError("orden_compra.almacen")}
                  almacenes={onboardingData.catalogos.almacenes}
                  sucursales={onboardingData.catalogos.sucursales}
                  emptyLabel="Seleccionar almacén…"
                  selectClassName={COMPACT_FIELD_CLS}
                  addressClassName="sm:col-span-2"
                />
              )}
            </form.Field>
          )}
        </form.Subscribe>

        {/* ── Proveedor ────────────────────────────────────────────────── */}
        <form.Field name="orden_compra.proveedor">
          {(field) => (
            <FormSelect
              label="Proveedor"
              className={COMPACT_FIELD_CLS}
              name={field.name}
              value={field.state.value}
              options={proveedorOptions}
              // La moneda del proveedor se preselecciona desde aquí y no desde
              // un efecto: al "Volver" del Step 2 el formulario se remonta y
              // la moneda capturada no debe moverse (EC-689).
              onChange={(event) =>
                requestProveedorChange(
                  coerceNumeric("orden_compra.proveedor", event.target.value) as number,
                  form.getFieldValue("orden_compra.moneda"),
                )
              }
              onBlur={() => {
                field.handleBlur();
                validateField("orden_compra.proveedor");
              }}
              error={getError("orden_compra.proveedor")}
            />
          )}
        </form.Field>

        {/* ── Moneda ───────────────────────────────────────────────────── */}
        <form.Field name="orden_compra.moneda">
          {(field) => (
            <FormSelect
              label="Moneda"
              className={COMPACT_FIELD_CLS}
              name={field.name}
              value={field.state.value}
              options={monedaOptions}
              onChange={(event) => {
                const nextValue = coerceNumeric(
                  "orden_compra.moneda",
                  event.target.value,
                ) as number;
                field.handleChange(nextValue);
                clearFieldErrors("orden_compra.moneda");
                clearFieldErrors("orden_compra.tipo_cambio");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("orden_compra.moneda");
              }}
              error={getError("orden_compra.moneda")}
            />
          )}
        </form.Field>

        {/* ── Tipo de cambio (solo fuera de MXN, #809) ─────────────────────
            Aparece y desaparece con la moneda, también cuando la fija el
            proveedor. */}
        <form.Subscribe selector={(state) => state.values.orden_compra.moneda}>
          {(monedaId) => (
            <form.Field name="orden_compra.tipo_cambio">
              {(field) => (
                <PurchaseOrderTipoCambioField
                  monedaCodigo={monedaCodigoDe(monedaId)}
                  className={COMPACT_FIELD_CLS}
                  name={field.name}
                  value={field.state.value ?? ""}
                  onValueChange={(raw) => {
                    field.handleChange(raw);
                    clearFieldErrors("orden_compra.tipo_cambio");
                  }}
                  onBlur={() => {
                    field.handleBlur();
                    validateField("orden_compra.tipo_cambio");
                  }}
                  error={getError("orden_compra.tipo_cambio")}
                />
              )}
            </form.Field>
          )}
        </form.Subscribe>

        {/* ── Tipo de compra ───────────────────────────────────────────────
            Decide la serie del folio al confirmar la orden. */}
        <form.Field name="orden_compra.tipo_compra">
          {(field) => (
            <FormSelect
              label="Tipo de compra"
              className={COMPACT_FIELD_CLS}
              name={field.name}
              value={field.state.value}
              options={TIPO_COMPRA_OPTIONS}
              onChange={(event) =>
                requestTipoCompraChange(field.state.value, event.target.value as TipoCompra)
              }
              onBlur={() => {
                field.handleBlur();
                validateField("orden_compra.tipo_compra");
              }}
              error={getError("orden_compra.tipo_compra")}
            />
          )}
        </form.Field>

        {/* ── Fecha de vencimiento (opcional) ───────────────────────────
            La fecha de generación (`fecha_oc`) no se captura: la fija el
            servidor al crear la orden. */}
        <form.Field name="orden_compra.fecha_vencimiento">
          {(field) => (
            <FormInput
              label="Fecha de vencimiento"
              className={COMPACT_FIELD_CLS}
              type="date"
              name={field.name}
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                clearFieldErrors("orden_compra.fecha_vencimiento");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("orden_compra.fecha_vencimiento");
              }}
              error={getError("orden_compra.fecha_vencimiento")}
            />
          )}
        </form.Field>

        {/* ── Referencia (opcional) ─────────────────────────────────────── */}
        <form.Field name="orden_compra.referencia">
          {(field) => (
            <FormInput
              label="Referencia"
              className={COMPACT_FIELD_CLS}
              placeholder="Compra inicial"
              forceUppercase
              name={field.name}
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                clearFieldErrors("orden_compra.referencia");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("orden_compra.referencia");
              }}
              error={getError("orden_compra.referencia")}
            />
          )}
        </form.Field>

        {/* ── Observaciones (ancho completo) ──────────────────────────── */}
        <form.Field name="orden_compra.observaciones">
          {(field) => (
            <div className="sm:col-span-2">
              <FormInput
                label="Observaciones"
                className={COMPACT_FIELD_CLS}
                forceUppercase
                name={field.name}
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  clearFieldErrors("orden_compra.observaciones");
                }}
                onBlur={() => {
                  field.handleBlur();
                  validateField("orden_compra.observaciones");
                }}
                error={getError("orden_compra.observaciones")}
              />
            </div>
          )}
        </form.Field>

        {/* ── Pedidos (opcional, varios; ancho completo) ──────────────────
            Solo con producto terminado: la materia prima no se liga a un
            pedido. */}
        <form.Subscribe selector={(state) => state.values.orden_compra.tipo_compra === "PT"}>
          {(isProductoTerminado) =>
            isProductoTerminado ? (
              <form.Field name="orden_compra.pedidos">
                {(field) => (
                  <div className="sm:col-span-2">
                    <PurchaseOrderPedidosField
                      value={field.state.value ?? []}
                      selection={pedidoSelection}
                      onChange={(ids) => {
                        field.handleChange(ids);
                        clearFieldErrors("orden_compra.pedidos");
                      }}
                      error={getError("orden_compra.pedidos")}
                    />
                  </div>
                )}
              </form.Field>
            ) : null
          }
        </form.Subscribe>
      </fieldset>

      {/* ── Submit ─────────────────────────────────────────────────────── */}
      <div className="flex justify-end">
        <FormSubmitButton isPending={isPending}>
          Guardar encabezado
        </FormSubmitButton>
      </div>
    </form>
  );
}
