"use client";

import { FormInput } from "@/src/components/FormInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormSubmitButton } from "@/src/components/FormButtons";
import type { PurchaseOrderOnboardingData } from "../interfaces/purchase-order-onboarding.interface";
import type { PurchaseOrder } from "../interfaces/purchase-order.interface";
import type { PurchaseOrderEditHeader } from "../schemas/purchase-order-edit.schema";
import { usePurchaseOrderEditForm } from "../hooks/usePurchaseOrderEditForm";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { TIPO_COMPRA_OPTIONS } from "../constants/purchaseOrderTipoCompra";
import type { TipoCompra } from "../interfaces/purchase-order.interface";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { PurchaseOrderPedidosField } from "./PurchaseOrderPedidosField";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { useTipoCompraChange } from "../hooks/useTipoCompraChange";
import type { PedidoSelectionMemory } from "../hooks/usePedidoSelectionMemory";
import { almacenTrasCambioDeSucursal } from "../utils/purchaseOrderDelivery";
import { PurchaseOrderAlmacenField } from "./PurchaseOrderAlmacenField";
import { PurchaseOrderTipoCambioField } from "./PurchaseOrderTipoCambioField";

interface PurchaseOrderEditStep1Props {
  /** Orden existente que se edita, leída fresca del detalle (pre-puebla el formulario). */
  initialData: PurchaseOrder;
  /** Encabezado capturado previamente; preserva la edición al volver desde el Step 2. */
  initialHeader?: PurchaseOrderEditHeader;
  /** Datos de onboarding (catálogos) ya cargados por el step manager. */
  onboardingData: PurchaseOrderOnboardingData;
  /** Errores por campo con los que el backend rechazó el PUT (ver el step manager). */
  initialServerErrors?: PurchaseOrderHeaderFieldErrors;
  /**
   * La orden ya tiene folio: el tipo de compra decide la serie del folio y el
   * backend rechaza cambiarlo, así que se bloquea (y el PUT lo omite). Lo
   * decide el step manager, el mismo valor que recibe el Step 2.
   */
  isTipoCompraLocked: boolean;
  /** Renglones capturados en el Step 2: cambiar el tipo de compra los descarta. */
  lineCount: number;
  /** Descarta los renglones (tras confirmar el cambio de tipo de compra). */
  onClearLines: () => void;
  /** Folio y cliente de los pedidos marcados; vive en el step manager (ver `usePedidoSelectionMemory`). */
  pedidoSelection: PedidoSelectionMemory;
  /** Llamado con el encabezado validado al continuar al paso de productos. */
  onSuccess: (header: PurchaseOrderEditHeader) => void;
}

/**
 * Step 1 del flujo de edición: edición del encabezado de la orden.
 *
 * Reutiliza las mismas primitivas de formulario que el Step 1 de creación,
 * pero con campos planos pre-poblados desde la orden. No realiza ninguna
 * llamada al API: al validar, pasa el encabezado al step manager.
 */
export function PurchaseOrderEditStep1({
  initialData,
  initialHeader,
  onboardingData,
  initialServerErrors,
  isTipoCompraLocked,
  lineCount,
  onClearLines,
  pedidoSelection,
  onSuccess,
}: PurchaseOrderEditStep1Props) {
  const {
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
  } = usePurchaseOrderEditForm({
    initialData,
    initialHeader,
    onboardingData,
    initialServerErrors,
    onSuccess,
  });

  const { requestChange: requestTipoCompraChange, confirmDialogProps } = useTipoCompraChange({
    lineCount,
    onClearLines,
    applyChange: (next) => {
      form.setFieldValue("tipo_compra", next);
      clearFieldErrors("tipo_compra");
    },
  });

  return (
    <form onSubmit={handleFormSubmit} className="space-y-6">
      <ConfirmDialog {...confirmDialogProps} />
      <fieldset className="space-y-6">
        {/* ── Sucursal ─────────────────────────────────────────────────── */}
        <form.Field name="sucursal">
          {(field) => (
            <FormSelect
              label="Sucursal"
              name={field.name}
              value={field.state.value}
              options={sucursalOptions}
              onChange={(event) => {
                const nextValue = coerceNumeric(
                  "sucursal",
                  event.target.value,
                ) as number;
                // El almacén destino es de UNA sucursal: al cambiarla se suelta
                // aquí y el PUT lo manda en `null`. El backend no lo limpia por
                // su cuenta en el PUT, así que sin esto quedaría el almacén de
                // la sucursal anterior. Al volver a la sucursal de la orden
                // regresa el guardado (y el PUT no lo manda).
                if (nextValue !== field.state.value) {
                  form.setFieldValue("almacen", almacenTrasCambioDeSucursal(nextValue, initialData));
                  clearFieldErrors("almacen");
                }
                field.handleChange(nextValue);
                clearFieldErrors("sucursal");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("sucursal");
              }}
              error={getError("sucursal")}
            />
          )}
        </form.Field>

        {/* ── Almacén destino (opcional al editar) + dirección de entrega ──
            (EC-796). El guardado en la orden se sigue mostrando aunque ya no
            esté en el catálogo (p. ej. inactivo), con el nombre que trae la
            orden; sin cambios, no se reenvía. */}
        <form.Subscribe selector={(state) => state.values.sucursal}>
          {(sucursalId) => (
            <form.Field name="almacen">
              {(field) => (
                <PurchaseOrderAlmacenField
                  name={field.name}
                  sucursalId={sucursalId}
                  value={field.state.value ?? 0}
                  onChange={(next) => {
                    field.handleChange(next);
                    clearFieldErrors("almacen");
                  }}
                  onBlur={() => {
                    field.handleBlur();
                    validateField("almacen");
                  }}
                  error={getError("almacen")}
                  almacenes={onboardingData.catalogos.almacenes}
                  sucursales={onboardingData.catalogos.sucursales}
                  emptyLabel="Sin almacén destino"
                  saved={
                    initialData.almacen
                      ? {
                          value: initialData.almacen,
                          label: initialData.almacen_nombre ?? `Almacén #${initialData.almacen}`,
                        }
                      : null
                  }
                />
              )}
            </form.Field>
          )}
        </form.Subscribe>

        {/* ── Proveedor ────────────────────────────────────────────────── */}
        <form.Field name="proveedor">
          {(field) => (
            <FormSelect
              label="Proveedor"
              name={field.name}
              value={field.state.value}
              options={proveedorOptions}
              onChange={(event) => {
                const nextValue = coerceNumeric(
                  "proveedor",
                  event.target.value,
                ) as number;
                field.handleChange(nextValue);
                clearFieldErrors("proveedor");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("proveedor");
              }}
              error={getError("proveedor")}
            />
          )}
        </form.Field>

        {/* ── Moneda ───────────────────────────────────────────────────── */}
        <form.Field name="moneda">
          {(field) => (
            <FormSelect
              label="Moneda"
              name={field.name}
              value={field.state.value}
              options={monedaOptions}
              onChange={(event) => {
                const nextValue = coerceNumeric(
                  "moneda",
                  event.target.value,
                ) as number;
                field.handleChange(nextValue);
                clearFieldErrors("moneda");
                clearFieldErrors("tipo_cambio");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("moneda");
              }}
              error={getError("moneda")}
            />
          )}
        </form.Field>

        {/* ── Tipo de cambio (solo fuera de MXN, #809) ─────────────────────
            Una orden en otra moneda guardada sin él lo trae vacío y no deja
            continuar hasta capturarlo. */}
        <form.Subscribe selector={(state) => state.values.moneda}>
          {(monedaId) => (
            <form.Field name="tipo_cambio">
              {(field) => (
                <PurchaseOrderTipoCambioField
                  monedaCodigo={monedaCodigoDe(monedaId)}
                  name={field.name}
                  value={field.state.value ?? ""}
                  onValueChange={(raw) => {
                    field.handleChange(raw);
                    clearFieldErrors("tipo_cambio");
                  }}
                  onBlur={() => {
                    field.handleBlur();
                    validateField("tipo_cambio");
                  }}
                  error={getError("tipo_cambio")}
                />
              )}
            </form.Field>
          )}
        </form.Subscribe>

        {/* ── Tipo de compra ───────────────────────────────────────────────
            Bloqueado cuando la orden ya tiene folio (ver `isTipoCompraLocked`). */}
        <form.Field name="tipo_compra">
          {(field) => (
            <div>
              <FormSelect
                label="Tipo de compra"
                name={field.name}
                value={field.state.value}
                options={TIPO_COMPRA_OPTIONS}
                disabled={isTipoCompraLocked}
                aria-describedby={isTipoCompraLocked ? "tipo_compra-locked-hint" : undefined}
                onChange={(event) =>
                  requestTipoCompraChange(field.state.value, event.target.value as TipoCompra)
                }
                onBlur={() => {
                  field.handleBlur();
                  validateField("tipo_compra");
                }}
                error={getError("tipo_compra")}
              />
              {isTipoCompraLocked && (
                <p
                  id="tipo_compra-locked-hint"
                  className="ml-1 mt-1 text-xs text-slate-500 dark:text-slate-400"
                >
                  No se puede cambiar: la orden ya tiene folio y este depende del tipo de compra.
                </p>
              )}
            </div>
          )}
        </form.Field>

        {/* ── Fecha de generación (solo lectura) ─────────────────────────
            La fija el servidor al crear la orden y el PUT no la envía. */}
        <FormInput
          label="Fecha de generación"
          name="fecha_oc"
          value={formatShortCalendarDate(fechaGeneracion)}
          readOnly
          disabled
        />

        {/* ── Fecha de vencimiento (opcional) ───────────────────────────── */}
        <form.Field name="fecha_vencimiento">
          {(field) => (
            <FormInput
              label="Fecha de vencimiento"
              type="date"
              name={field.name}
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                clearFieldErrors("fecha_vencimiento");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("fecha_vencimiento");
              }}
              error={getError("fecha_vencimiento")}
            />
          )}
        </form.Field>

        {/* ── Referencia (opcional) ─────────────────────────────────────── */}
        <form.Field name="referencia">
          {(field) => (
            <FormInput
              label="Referencia"
              placeholder="Compra inicial"
              forceUppercase
              name={field.name}
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                clearFieldErrors("referencia");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("referencia");
              }}
              error={getError("referencia")}
            />
          )}
        </form.Field>

        {/* ── Observaciones ────────────────────────────────────────────── */}
        <form.Field name="observaciones">
          {(field) => (
            <FormInput
              label="Observaciones"
              forceUppercase
              name={field.name}
              value={field.state.value}
              onChange={(event) => {
                field.handleChange(event.target.value);
                clearFieldErrors("observaciones");
              }}
              onBlur={() => {
                field.handleBlur();
                validateField("observaciones");
              }}
              error={getError("observaciones")}
            />
          )}
        </form.Field>

        {/* ── Pedidos (opcional, varios) ───────────────────────────────────
            `pedidos_vinculados` da folio, cliente y estado de los ya ligados:
            un cancelado o inactivo sigue marcado, con su aviso. */}
        <form.Field name="pedidos">
          {(field) => (
            <PurchaseOrderPedidosField
              value={field.state.value ?? []}
              linkedPedidos={initialData.pedidos_vinculados}
              selection={pedidoSelection}
              onChange={(ids) => {
                field.handleChange(ids);
                clearFieldErrors("pedidos");
              }}
              error={getError("pedidos")}
            />
          )}
        </form.Field>
      </fieldset>

      {/* ── Continuar a productos ──────────────────────────────────────── */}
      <div className="flex justify-end pt-2">
        <FormSubmitButton isPending={false}>Continuar</FormSubmitButton>
      </div>
    </form>
  );
}
