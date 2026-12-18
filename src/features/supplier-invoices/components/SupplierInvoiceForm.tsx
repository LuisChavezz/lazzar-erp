"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useStore } from "@tanstack/react-form";
import { FormInput } from "@/src/components/FormInput";
import { MoneyInput } from "@/src/components/MoneyInput";
import { FormTextarea } from "@/src/components/FormTextarea";
import {
  FormCancelButton,
  FormSecondaryButton,
  FormSubmitButton,
} from "@/src/components/FormButtons";
import { Button } from "@/src/components/Button";
import { FormSection } from "@/src/components/FormSection";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import {
  DeleteIcon,
  ExclamationTriangleIcon,
  InfoIcon,
  PlusIcon,
  RejectIcon,
} from "@/src/components/Icons";
import {
  formatExactQuantityValue,
  formatMoneyValueOrDash,
} from "@/src/utils/formatCurrency";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import {
  DESCUENTO_MANUAL_AVISO,
  calcularImportesLinea,
  calcularTotales,
  centavosAMoneda,
} from "../schemas/supplier-invoice.schema";
import type { FacturaProveedor } from "../interfaces/supplier-invoice.interface";
import type {
  PurchaseOrder,
  PurchaseOrderReceipt,
} from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import { useSupplierInvoiceForm } from "../hooks/useSupplierInvoiceForm";
import type {
  SupplierInvoicePendingCreate,
  SupplierInvoiceRetryTarget,
} from "../hooks/useCreateSupplierInvoice";
import { SUPPLIER_INVOICE_PENDING_NOTE_ID } from "../constants/supplierInvoiceWizard";
import { ReceptionLinesSelectorDialog } from "./ReceptionLinesSelectorDialog";
import { SupplierInvoiceTipoCambioField } from "./SupplierInvoiceTipoCambioField";
import { describeVariant } from "@/src/utils/variantLabel";

interface SupplierInvoiceFormProps {
  /** OC y recepción elegidas en el Paso 1 del asistente. */
  oc: PurchaseOrder;
  recepcion: PurchaseOrderReceipt;
  /** Regresa al Paso 1, descartando lo capturado aquí. */
  onBack: () => void;
  /** Recibe la factura recién creada (respuesta del POST). */
  onSuccess?: (factura: FacturaProveedor) => void;
  /** Candado del envío, del asistente (ver `useSupplierInvoiceForm`). */
  submitLockRef: RefObject<boolean>;
  /** El alta pendiente (`useSupplierInvoicePendingCreate`), de la lista. */
  pendingCreate: SupplierInvoicePendingCreate;
  /**
   * Donde el formulario se registra (su recepción y su reparto de errores) para
   * el rechazo de "Reintentar envío" del asistente (EC-1098).
   */
  retryTargetRef?: RefObject<SupplierInvoiceRetryTarget | null>;
}

/** Copy único de lo que implica registrar, pintado junto a los botones de envío. */
const REGISTRAR_AVISO =
  "Registrar genera la cuenta por pagar con el total de esta factura y congela sus importes: después ya no podrá cambiar el total, el proveedor, la moneda ni el tipo de cambio, ni volver a borrador.";

/**
 * Paso 2 ("Partidas") del alta de factura de proveedor: datos de la factura,
 * partidas de la recepción y totales DERIVADOS de ellas. La OC y la recepción
 * llegan del Paso 1; para cambiarlas se regresa (lo capturado se descarta).
 */
export default function SupplierInvoiceForm({
  oc: ordenCompra,
  recepcion: recepcionElegida,
  onBack,
  onSuccess,
  submitLockRef,
  pendingCreate,
  retryTargetRef,
}: SupplierInvoiceFormProps) {
  const {
    form,
    formRef,
    retryTarget,
    isPending,
    lineKeys,
    serverBanner,
    bannerErrorTick,
    dismissBanner,
    getError,
    clearError,
    addLines,
    removeLine,
    submitAs,
    handleFormSubmit,
    handleReset,
  } = useSupplierInvoiceForm({
    oc: ordenCompra,
    recepcion: recepcionElegida,
    onSuccess,
    submitLockRef,
    pendingCreate,
  });

  const [isLinesPickerOpen, setIsLinesPickerOpen] = useState(false);

  // El rechazo de "Reintentar envío" se reparte aquí, como el del alta, solo si
  // es de esta misma recepción (lo compara el asistente).
  useEffect(() => {
    if (!retryTargetRef) return;
    retryTargetRef.current = retryTarget;
    return () => {
      retryTargetRef.current = null;
    };
  });

  // Mismo recurso que `PolizaForm`: el banner vive arriba y el usuario puede
  // estar desplazado en las partidas cuando llega el rechazo.
  const bannerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (bannerErrorTick > 0) {
      bannerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [bannerErrorTick]);

  // ── Suscripciones reactivas ──────────────────────────────────────────────
  const oc = useStore(form.store, (state) => state.values.oc);
  const ocFolio = useStore(form.store, (state) => state.values.oc_folio);
  const recepcion = useStore(form.store, (state) => state.values.recepcion);
  const recepcionFolio = useStore(form.store, (state) => state.values.recepcion_folio);
  const proveedorNombre = useStore(form.store, (state) => state.values.proveedor_nombre);
  const monedaCodigo = useStore(form.store, (state) => state.values.moneda_codigo);
  const sucursalNombre = useStore(form.store, (state) => state.values.sucursal_nombre);
  const tasaIva = useStore(form.store, (state) => state.values.tasa_iva);
  const lines = useStore(form.store, (state) => state.values.factura_proveedor_detalles);
  const objetivo = useStore(form.store, (state) => state.values.estatus_objetivo);

  const money = (cents: number) => formatMoneyValueOrDash(centavosAMoneda(cents), monedaCodigo);

  // Totales DERIVADOS con la misma función que `buildSupplierInvoicePayload`: lo
  // que se ve aquí es exactamente lo que viaja y lo que copiará la CxP.
  const totales = calcularTotales(lines, tasaIva);
  const selectedDetalleIds = lines.map((line) => line.recepcion_detalle);

  /** Error de la sección de OC: la OC misma o cualquiera de sus derivados. */
  const ocError =
    getError("oc") ?? getError("proveedor") ?? getError("moneda") ?? getError("sucursal");

  return (
    <>
      <form ref={formRef} onSubmit={handleFormSubmit} className="w-full">
        {/* Con un envío sin respuesta, solo lectura: «Reintentar envío» manda lo
            ENVIADO, así que un cambio aquí no viajaría (EC-1098). */}
        <fieldset disabled={isPending || pendingCreate.isBlocked} className="space-y-6">
          {serverBanner && (
            <div
              ref={bannerRef}
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/20 px-4 py-3"
            >
              <ExclamationTriangleIcon
                className="w-5 h-5 text-red-500 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <p className="flex-1 text-sm text-red-700 dark:text-red-300 whitespace-pre-line">
                {serverBanner}
              </p>
              <button
                type="button"
                onClick={dismissBanner}
                aria-label="Descartar aviso"
                className="p-1 rounded-lg text-red-500 hover:bg-red-100 dark:hover:bg-red-500/10 transition-colors cursor-pointer"
              >
                <RejectIcon className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* ── Documento (elegido en el Paso 1) ─────────────────────────── */}
          <FormSection
            title="Orden de compra y recepción"
            description="Proveedor, moneda y sucursal se toman de la orden de compra"
          >
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-2 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 px-4 py-3 text-sm">
              <div className="min-w-0">
                <dt className="text-xs text-slate-400 dark:text-slate-500">Orden de compra</dt>
                <dd className="font-semibold text-slate-800 dark:text-white truncate">{ocFolio}</dd>
                <dd className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {proveedorNombre || "Sin proveedor"}
                  {monedaCodigo ? ` · ${monedaCodigo}` : ""}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-slate-400 dark:text-slate-500">Recepción</dt>
                <dd className="font-semibold text-slate-800 dark:text-white truncate">{recepcionFolio}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-slate-400 dark:text-slate-500">Sucursal</dt>
                <dd className="text-slate-700 dark:text-slate-200 truncate">
                  {sucursalNombre || "Sin sucursal"}
                </dd>
              </div>
            </dl>
            {/* El backend puede rechazar la OC, la recepción o sus derivados: el
                mensaje se pinta junto al documento que los determina. */}
            {(ocError ?? getError("recepcion")) && (
              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
                {(ocError ?? getError("recepcion"))?.message}
              </p>
            )}
          </FormSection>

          {/* ── Datos de la factura ─────────────────────────────────────── */}
          <FormSection
            title="Datos de la factura"
            description="Folio del proveedor, vencimiento y tasa de impuesto"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-4 gap-y-3">
              <form.Field name="folio">
                {(field) => (
                  <FormInput
                    label="Folio"
                    placeholder="Folio de la factura del proveedor"
                    forceUppercase
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(event.target.value);
                      clearError("folio");
                    }}
                    error={getError("folio")}
                    className={COMPACT_FIELD_CLS}
                  />
                )}
              </form.Field>

              <form.Field name="fecha_vencimiento">
                {(field) => (
                  <div>
                    <FormInput
                      label="Fecha de vencimiento"
                      type="date"
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearError("fecha_vencimiento");
                      }}
                      error={getError("fecha_vencimiento")}
                      className={COMPACT_FIELD_CLS}
                    />
                    {!getError("fecha_vencimiento") && (
                      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                        Opcional en borrador; requerida para registrar.
                      </p>
                    )}
                  </div>
                )}
              </form.Field>

              <form.Field name="tasa_iva">
                {(field) => (
                  <FormInput
                    label="Tasa de IVA (%)"
                    inputMode="decimal"
                    placeholder="Ej. 16"
                    name={field.name}
                    value={field.state.value}
                    onChange={(event) => {
                      field.handleChange(sanitizeDecimalInput(event.target.value, 2));
                      clearError("tasa_iva");
                    }}
                    error={getError("tasa_iva")}
                    className={COMPACT_FIELD_CLS}
                  />
                )}
              </form.Field>

              <form.Field name="tipo_cambio">
                {(field) => (
                  <SupplierInvoiceTipoCambioField
                    monedaCodigo={monedaCodigo}
                    name={field.name}
                    value={field.state.value}
                    onValueChange={(raw) => {
                      field.handleChange(raw);
                      clearError("tipo_cambio");
                    }}
                    error={getError("tipo_cambio")}
                    ocTipoCambio={ordenCompra.tipo_cambio}
                  />
                )}
              </form.Field>

              <div className="md:col-span-3">
                <form.Field name="observaciones">
                  {(field) => (
                    <FormTextarea
                      label="Observaciones"
                      rows={2}
                      placeholder="Notas internas de la factura (opcional)"
                      name={field.name}
                      value={field.state.value}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        clearError("observaciones");
                      }}
                      error={getError("observaciones")}
                      className={COMPACT_FIELD_CLS}
                    />
                  )}
                </form.Field>
              </div>
            </div>
          </FormSection>

          {/* ── Partidas ────────────────────────────────────────────────── */}
          <FormSection
            title="Partidas"
            description="No se pueden modificar después de guardar la factura"
          >
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                rounded="full"
                onClick={() => setIsLinesPickerOpen(true)}
              >
                <span className="inline-flex items-center gap-1.5">
                  <PlusIcon className="w-3.5 h-3.5" />
                  Agregar partidas
                </span>
              </Button>
            </div>
            <div>
              {getError("factura_proveedor_detalles") && (
                <p
                  className="mb-3 text-sm font-medium text-rose-600 dark:text-rose-400"
                >
                  {getError("factura_proveedor_detalles")?.message}
                </p>
              )}

              <form.Field name="factura_proveedor_detalles" mode="array">
                {(arrayField) =>
                  arrayField.state.value.length === 0 ? (
                    <p className="text-sm text-slate-400 dark:text-slate-500 italic text-center py-8">
                      Sin partidas seleccionadas.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {arrayField.state.value.map((line, index) => {
                        const lineFormError = getError(
                          `factura_proveedor_detalles.${index}._form`,
                        );
                        const importes = calcularImportesLinea(line, tasaIva);
                        // Con color y talla: dos partidas del mismo producto no
                        // se ven ni se anuncian igual (EC-1088).
                        const prenda = describeVariant({
                          nombre: line.producto_nombre,
                          color: line.producto_variante_color,
                          talla: line.producto_variante_talla,
                        });
                        return (
                          <div
                            key={lineKeys[index] ?? index}
                            className="rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 p-4 space-y-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-500/20 px-2 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                  {index + 1}
                                </span>
                                <div className="min-w-0">
                                  <p
                                    className="text-sm font-semibold text-slate-800 dark:text-white truncate"
                                    title={prenda}
                                  >
                                    {prenda}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Recibido {formatExactQuantityValue(line.cantidad_recibida)}
                                    {line.cantidad_facturada_previa !== "0" &&
                                      ` · Ya facturado ${formatExactQuantityValue(line.cantidad_facturada_previa)}`}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeLine(index)}
                                aria-label={`Quitar ${prenda}`}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
                              >
                                <DeleteIcon className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>

                            {line.precio_oc_oculto && (
                              <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                                <InfoIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                La orden de compra no muestra precios para tu rol: captura el
                                precio de la factura.
                              </p>
                            )}

                            {/* Mismo patrón de aviso que el precio oculto. Solo aparece
                                cuando el descuento de la OC era distinto de cero o el
                                renglón de OC no cuadraba — nunca en el camino normal. */}
                            {line.descuento_manual_requerido && (
                              <p className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                                <InfoIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                {DESCUENTO_MANUAL_AVISO}
                              </p>
                            )}

                            {lineFormError && (
                              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
                                {lineFormError.message}
                              </p>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                              <form.Field name={`factura_proveedor_detalles[${index}].cantidad`}>
                                {(field) => (
                                  <FormInput
                                    label="Cantidad"
                                    aria-label={`Cantidad de ${prenda}`}
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    name={field.name}
                                    value={field.state.value}
                                    onChange={(event) => {
                                      // Se sanea a 4 decimales, NO a 2: si recortara al
                                      // teclear, una cantidad sembrada con 3–4 decimales
                                      // perdería su valor real al primer toque sin que
                                      // nadie lo decidiera. El esquema bloquea los
                                      // decimales de más con su mensaje.
                                      field.handleChange(
                                        sanitizeDecimalInput(event.target.value, 4),
                                      );
                                      clearError(`factura_proveedor_detalles.${index}.cantidad`);
                                    }}
                                    error={getError(`factura_proveedor_detalles.${index}.cantidad`)}
                                    className={COMPACT_FIELD_CLS}
                                  />
                                )}
                              </form.Field>

                              <form.Field
                                name={`factura_proveedor_detalles[${index}].precio_unitario`}
                              >
                                {(field) => (
                                  <MoneyInput
                                    label="Precio unitario"
                                    placeholder="0.00"
                                    name={field.name}
                                    value={field.state.value}
                                    onValueChange={(raw) => {
                                      field.handleChange(
                                        sanitizeDecimalInput(raw, 2),
                                      );
                                      clearError(
                                        `factura_proveedor_detalles.${index}.precio_unitario`,
                                      );
                                    }}
                                    error={getError(
                                      `factura_proveedor_detalles.${index}.precio_unitario`,
                                    )}
                                    className={COMPACT_FIELD_CLS}
                                  />
                                )}
                              </form.Field>

                              <form.Field name={`factura_proveedor_detalles[${index}].descuento`}>
                                {(field) => (
                                  <MoneyInput
                                    label="Descuento (importe)"
                                    placeholder={line.descuento_manual_requerido ? "Capturar" : "0.00"}
                                    name={field.name}
                                    value={field.state.value}
                                    onValueChange={(raw) => {
                                      field.handleChange(
                                        sanitizeDecimalInput(raw, 2),
                                      );
                                      clearError(`factura_proveedor_detalles.${index}.descuento`);
                                    }}
                                    error={getError(
                                      `factura_proveedor_detalles.${index}.descuento`,
                                    )}
                                    className={COMPACT_FIELD_CLS}
                                  />
                                )}
                              </form.Field>
                            </div>

                            {/* Importes DERIVADOS del renglón: no son editables. El
                                subtotal es el BRUTO, el mismo que se guarda y que
                                muestra el detalle (total = subtotal − descuento + impuesto). */}
                            <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                              <span>
                                Subtotal{" "}
                                <strong className="text-slate-700 dark:text-slate-200">
                                  {importes ? money(importes.brutoCents) : "—"}
                                </strong>
                              </span>
                              {importes && importes.descuentoCents > 0 && (
                                <span>
                                  Descuento{" "}
                                  <strong className="text-slate-700 dark:text-slate-200">
                                    − {money(importes.descuentoCents)}
                                  </strong>
                                </span>
                              )}
                              <span>
                                Impuesto{" "}
                                <strong className="text-slate-700 dark:text-slate-200">
                                  {importes ? money(importes.impuestoCents) : "—"}
                                </strong>
                              </span>
                              <span>
                                Total{" "}
                                <strong className="text-slate-800 dark:text-white">
                                  {importes ? money(importes.totalCents) : "—"}
                                </strong>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                }
              </form.Field>
            </div>
          </FormSection>

          {/* ── Totales (derivados, no editables) ───────────────────────── */}
          <FormSection title="Totales">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-6">
                <div className="max-w-md">
                  <p className="text-xs text-slate-500">
                    Se calculan a partir de las partidas y no se capturan. Al registrar, la
                    cuenta por pagar copia este total.
                  </p>
                  {!totales.completo && lines.length > 0 && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-2">
                      Hay partidas con datos inválidos o sin tasa de IVA: los totales están
                      incompletos.
                    </p>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm tabular-nums min-w-56">
                  <dt className="text-slate-500 dark:text-slate-400">Subtotal</dt>
                  <dd className="text-right text-slate-700 dark:text-slate-200">
                    {money(totales.subtotalCents)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Descuento</dt>
                  <dd className="text-right text-slate-700 dark:text-slate-200">
                    − {money(totales.descuentoCents)}
                  </dd>
                  <dt className="text-slate-500 dark:text-slate-400">Impuestos</dt>
                  <dd className="text-right text-slate-700 dark:text-slate-200">
                    {money(totales.impuestosCents)}
                  </dd>
                  <dt className="font-semibold text-slate-800 dark:text-white pt-1 border-t border-slate-100 dark:border-white/10">
                    Total
                  </dt>
                  <dd className="text-right text-lg font-bold text-slate-900 dark:text-white pt-1 border-t border-slate-100 dark:border-white/10">
                    {money(totales.totalCents)}
                  </dd>
                </dl>
              </div>
            </div>
          </FormSection>

          <div className="flex flex-col items-end gap-3">
            <p className="max-w-xl text-right text-xs text-slate-500 dark:text-slate-400">
              {REGISTRAR_AVISO}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <FormSecondaryButton label="Regresar" onClick={onBack} disabled={isPending} />
              <FormCancelButton onClick={handleReset} disabled={isPending} />
              {/* El `fieldset` deshabilita ambos botones durante el envío; la
                  etiqueta de pendiente solo va en el que se pulsó. */}
              <FormSubmitButton
                type="button"
                onClick={() => submitAs("Borrador")}
                isPending={isPending && objetivo === "Borrador"}
                // Con un alta sin respuesta no se registra otra (ver el aviso).
                disabled={isPending || pendingCreate.isBlocked}
                aria-describedby={pendingCreate.isBlocked ? SUPPLIER_INVOICE_PENDING_NOTE_ID : undefined}
                loadingLabel="Guardando..."
                className="bg-slate-600! hover:bg-slate-700! focus:ring-slate-500!"
              >
                Guardar borrador
              </FormSubmitButton>
              <FormSubmitButton
                type="button"
                onClick={() => submitAs("Registrada")}
                isPending={isPending && objetivo === "Registrada"}
                disabled={isPending || pendingCreate.isBlocked}
                aria-describedby={pendingCreate.isBlocked ? SUPPLIER_INVOICE_PENDING_NOTE_ID : undefined}
                loadingLabel="Registrando..."
                className="bg-amber-600! hover:bg-amber-700! focus:ring-amber-500!"
              >
                Registrar y generar cuenta por pagar
              </FormSubmitButton>
            </div>
          </div>
        </fieldset>
      </form>

      <ReceptionLinesSelectorDialog
        open={isLinesPickerOpen}
        onOpenChange={setIsLinesPickerOpen}
        ocId={oc}
        recepcionId={recepcion}
        monedaCodigo={monedaCodigo}
        alreadySelectedIds={selectedDetalleIds}
        onConfirm={addLines}
      />
    </>
  );
}
