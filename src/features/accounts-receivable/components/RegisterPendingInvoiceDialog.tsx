"use client";

/**
 * RegisterPendingInvoiceDialog
 *
 * Diálogo de un paso para registrar manualmente una factura pendiente por
 * cobrar (`POST /finanzas/facturas/registrar-pendiente-cobro/`). El backend crea
 * la factura y su cuenta por cobrar en la misma operación.
 *
 * El cuerpo (formulario + hook) vive en un componente interno que solo se monta
 * cuando el diálogo está abierto: así los catálogos (clientes, monedas, pedidos)
 * se cargan bajo demanda y el estado se reinicia al cerrar (Radix desmonta el
 * contenido). Sigue el patrón de `CreateInvoiceDialog` / `StockMovementForm`.
 */

import { useId, useRef, useState } from "react";
import type { RefObject } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "@tanstack/react-form";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { Loader } from "@/src/components/Loader";
import { FormInput } from "@/src/components/FormInput";
import { MoneyInput } from "@/src/components/MoneyInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormTextarea } from "@/src/components/FormTextarea";
import { FormCancelButton, FormSubmitButton } from "@/src/components/FormButtons";
import { FormSection } from "@/src/components/FormSection";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { formatCurrency } from "@/src/utils/formatCurrency";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import { requiresTipoCambio } from "@/src/utils/tipoCambio";
import { useRegisterPendingInvoiceForm } from "../hooks/useRegisterPendingInvoiceForm";
import {
  describeRegisterPendingInvoiceSubmission,
  registerPendingInvoiceMutationKey,
  useRegisterPendingInvoicePendingCreate,
  type RegisterPendingInvoicePendingCreate,
} from "../hooks/useRegisterPendingInvoice";
import { MONEY_REGEX, toCents } from "../schemas/register-pending-invoice.schema";
import type { PedidoListItem } from "@/src/features/orders/interfaces/order.interface";
import { CxcPedidoPicker } from "./CxcPedidoPicker";

/** Id del aviso del envío pendiente, para `aria-describedby` de lo que bloquea. */
const PENDING_NOTE_ID = "cxc-pendiente-sin-respuesta-note";

function RegisterPendingInvoiceForm({
  onClose,
  submitLockRef,
  pendingCreate,
}: {
  onClose: () => void;
  submitLockRef: RefObject<boolean>;
  pendingCreate: RegisterPendingInvoicePendingCreate;
}) {
  const {
    form,
    isPending,
    isLoadingCatalogs,
    isErrorCatalogs,
    customerOptions,
    currencyOptions,
    getCurrencyCode,
    getError,
    clearFieldErrors,
    handleFormSubmit,
    handleReset,
    isBlocked,
    retryPendingCreate,
  } = useRegisterPendingInvoiceForm({ onSuccess: onClose, submitLockRef, pendingCreate });

  // Suscripciones reactivas para el filtro de pedidos y el total esperado.
  const clienteValue = useStore(form.store, (s) => s.values.cliente);
  const monedaValue = useStore(form.store, (s) => s.values.moneda);
  const subtotalValue = useStore(form.store, (s) => s.values.subtotal);
  const descuentoValue = useStore(form.store, (s) => s.values.descuento);
  const impuestosValue = useStore(form.store, (s) => s.values.impuestos);
  const totalValue = useStore(form.store, (s) => s.values.total);

  // Moneda elegida: rotula los importes con su código y, fuera de MXN, pide el
  // tipo de cambio. Sin moneda los importes no llevan prefijo: un "$" afirmaría
  // una moneda que aún no se eligió.
  const monedaCodigo = getCurrencyCode(monedaValue);
  const tipoCambioId = useId();
  const tipoCambioHelpId = `${tipoCambioId}-help`;
  const needsTipoCambio = requiresTipoCambio(monedaCodigo);
  const amountPrefix = monedaCodigo || undefined;
  const amountClass = amountPrefix ? `${COMPACT_FIELD_CLS} pl-10!` : COMPACT_FIELD_CLS;

  // El pedido elegido completo: lo pinta fijo el selector (puede no venir en la
  // página de búsqueda) y de él salen los importes. El formulario guarda su id.
  const [selectedPedido, setSelectedPedido] = useState<PedidoListItem | null>(null);
  // El pedido elegido no trae importes (rol sin contabilidad de ventas ni de
  // compras, EC-784): no se autollenan y se avisa para capturarlos a mano.
  const [pedidoSinImportes, setPedidoSinImportes] = useState(false);

  // Total esperado (subtotal − descuento + impuestos), solo cuando el subtotal
  // es un monto válido. Sirve de guía; la validación real corre en el submit.
  const amountsValid = [subtotalValue, descuentoValue, impuestosValue].every((v) =>
    MONEY_REGEX.test(v),
  );
  const expectedTotalCents = amountsValid
    ? toCents(subtotalValue) - toCents(descuentoValue) + toCents(impuestosValue)
    : null;
  const totalMatches =
    expectedTotalCents !== null &&
    MONEY_REGEX.test(totalValue) &&
    toCents(totalValue) === expectedTotalCents;

  // El total mínimo que el schema acepta es 0.01 (`requiredMoney` exige > 0 y
  // `MONEY_REGEX` rechaza negativos). Si el total esperado cae por debajo, los
  // importes capturados son inconsistentes (p. ej. descuento > subtotal +
  // impuestos): ofrecer "Usar" escribiría un valor condenado a fallar la
  // validación, así que no se ofrece —el usuario debe corregir los importes—.
  const expectedTotalSubmittable =
    expectedTotalCents !== null && expectedTotalCents >= 1;

  const applyExpectedTotal = () => {
    if (expectedTotalCents === null || expectedTotalCents < 1) return;
    form.setFieldValue("total", (expectedTotalCents / 100).toFixed(2));
    clearFieldErrors("total");
  };

  /** Vuelve subtotal/descuento/impuestos/total a su estado vacío (= DEFAULT_VALUES). */
  const clearAmountFields = () => {
    form.setFieldValue("subtotal", "");
    form.setFieldValue("descuento", "0.00");
    form.setFieldValue("impuestos", "0.00");
    form.setFieldValue("total", "");
    clearFieldErrors("subtotal");
    clearFieldErrors("descuento");
    clearFieldErrors("impuestos");
    clearFieldErrors("total");
  };

  /**
   * El pedido no expone montos de "descuento"/"impuestos" propios que encajen en
   * el modelo del formulario, así que se derivan del delta gran_total − subtotal
   * (en centavos). Ese delta puede ser:
   *   • positivo → cargos/impuestos netos (ieps, flete, seguros, iva): va a
   *     `impuestos`.
   *   • negativo → descuento neto (descuento_global supera a los cargos): va a
   *     `descuento` (como magnitud positiva).
   * Colocar el delta en el campo según su signo mantiene ambos importes >= 0
   * (nunca un negativo que `MONEY_REGEX` rechazaría) y hace que la identidad
   * cruzada total = subtotal − descuento + impuestos del schema se cumpla exacta
   * para cualquier pedido, ya que `total` siempre es `gran_total`.
   */
  const applyPedidoAmounts = (order: PedidoListItem): boolean => {
    // El listado QUITA `subtotal`/`gran_total` a quien no ve importes de
    // pedidos (EC-784). Sin alguno de los dos (o con uno que no es un monto) no
    // se autollena nada: `toCents` de un ausente daría NaN.
    const subtotal = order.subtotal;
    const total = order.gran_total;
    if (
      subtotal === undefined ||
      total === undefined ||
      !MONEY_REGEX.test(subtotal) ||
      !MONEY_REGEX.test(total)
    ) {
      return false;
    }
    const deltaCents = toCents(total) - toCents(subtotal);
    const descuento = deltaCents < 0 ? (-deltaCents / 100).toFixed(2) : "0.00";
    const impuestos = deltaCents > 0 ? (deltaCents / 100).toFixed(2) : "0.00";
    form.setFieldValue("subtotal", subtotal);
    form.setFieldValue("descuento", descuento);
    form.setFieldValue("impuestos", impuestos);
    form.setFieldValue("total", total);
    clearFieldErrors("subtotal");
    clearFieldErrors("descuento");
    clearFieldErrors("impuestos");
    clearFieldErrors("total");
    return true;
  };

  // ── Acoplamiento pedido → importes (fuente única) ────────────────────────
  // Todo cambio de pedido pasa por aquí: auto-llena los importes desde el pedido
  // elegido, o los limpia si no hay pedido o el pedido no trae importes.
  const selectPedido = (order: PedidoListItem | null) => {
    setSelectedPedido(order);
    form.setFieldValue("pedido", order?.id ?? 0);
    clearFieldErrors("pedido");
    const applied = order ? applyPedidoAmounts(order) : false;
    if (!applied) clearAmountFields();
    setPedidoSinImportes(order !== null && !applied);
  };

  // Cliente y moneda son las FK que filtran los pedidos: al cambiar cualquiera,
  // el pedido elegido deja de ser válido, así que se quita y sus importes se
  // limpian. Fuente única para los onChange de cliente y moneda.
  const resetPedido = () => selectPedido(null);

  if (isLoadingCatalogs) {
    return (
      <Loader
        className="py-12"
        title="Cargando catálogos"
        message="Obteniendo clientes, monedas y pedidos..."
      />
    );
  }

  // Si algún catálogo (clientes/monedas/pedidos) falló, no se renderiza el
  // formulario con selects vacíos —que se confundirían con catálogos vacíos—:
  // se muestra un error explícito. Mismo patrón que `PurchaseOrderOnboardingStep1`.
  if (isErrorCatalogs) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          No se pudieron cargar los catálogos
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          Revisa tu conexión e intenta abrir el diálogo de nuevo.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleFormSubmit} className="w-full">
      {/* Con el envío sin respuesta todo queda de solo lectura: «Reintentar
          envío» manda lo mismo que ya viajó (EC-1110). */}
      <fieldset disabled={isPending || isBlocked} className="space-y-5">
        <FormSection title="Cliente y moneda" description="Filtran los pedidos que se pueden ligar">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
            <form.Field name="cliente">
              {(field) => (
                <FormSelect
                  label="Cliente *"
                  name={field.name}
                  value={field.state.value}
                  options={[
                    { value: 0, label: "Seleccionar cliente..." },
                    ...customerOptions,
                  ]}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    field.handleChange(Number.isNaN(next) ? 0 : next);
                    clearFieldErrors("cliente");
                    // El pedido depende del cliente: se resetea al cambiarlo, junto
                    // con los montos que hubiera auto-llenado.
                    resetPedido();
                  }}
                  onBlur={field.handleBlur}
                  error={getError("cliente")}
                  className={COMPACT_FIELD_CLS}
                />
              )}
            </form.Field>

            <form.Field name="moneda">
              {(field) => (
                <FormSelect
                  label="Moneda *"
                  name={field.name}
                  value={field.state.value}
                  options={[
                    { value: 0, label: "Seleccionar moneda..." },
                    ...currencyOptions,
                  ]}
                  onChange={(event) => {
                    const next = Number(event.target.value);
                    field.handleChange(Number.isNaN(next) ? 0 : next);
                    clearFieldErrors("moneda");
                    // El tipo de cambio es de la moneda anterior: se descarta.
                    form.setFieldValue("tipo_cambio", "");
                    clearFieldErrors("tipo_cambio");
                    // El pedido depende de la moneda: se resetea al cambiarla, junto
                    // con los montos que hubiera auto-llenado.
                    resetPedido();
                  }}
                  onBlur={field.handleBlur}
                  error={getError("moneda")}
                  className={COMPACT_FIELD_CLS}
                />
              )}
            </form.Field>
          </div>

          {/* ── Tipo de cambio (solo fuera de MXN) ───────────────────────── */}
          {needsTipoCambio && (
            <form.Field name="tipo_cambio">
              {(field) => (
                <div>
                  <MoneyInput
                    decimals={6}
                    id={tipoCambioId}
                    label={`Tipo de cambio (MXN por ${monedaCodigo || "unidad"}) *`}
                    aria-describedby={tipoCambioHelpId}
                    placeholder="0.000000"
                    autoComplete="off"
                    name={field.name}
                    value={field.state.value}
                    onValueChange={(raw) => {
                      field.handleChange(sanitizeDecimalInput(raw, 6));
                      clearFieldErrors("tipo_cambio");
                    }}
                    onBlur={field.handleBlur}
                    error={getError("tipo_cambio")}
                    className={COMPACT_FIELD_CLS}
                  />
                  <p
                    id={tipoCambioHelpId}
                    className="mt-1 ml-1 text-xs text-slate-500 dark:text-slate-400"
                  >
                    Pesos por cada {monedaCodigo || "unidad"}. La factura se registra ya emitida
                    y, si la empresa contabiliza, su póliza va en pesos; no podrá cambiarse
                    después.
                  </p>
                </div>
              )}
            </form.Field>
          )}
        </FormSection>

        {/* Pedido (opcional, buscado por cliente + moneda), folio y vencimiento. */}
        <FormSection title="Factura">
          <div className="space-y-1">
            <CxcPedidoPicker
              cliente={clienteValue}
              moneda={monedaValue}
              selected={selectedPedido}
              onSelect={selectPedido}
              onClear={() => selectPedido(null)}
              disabled={isPending}
            />
            {getError("pedido")?.message && (
              <p role="alert" className="ml-1 text-xs text-red-500">
                {getError("pedido")?.message}
              </p>
            )}
            {pedidoSinImportes && (
              <p role="status" className="ml-1 text-xs text-amber-600 dark:text-amber-400">
                Tu rol no ve los importes de los pedidos: captura los importes a mano.
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
            <form.Field name="folio">
              {(field) => (
                <FormInput
                  label="Folio (opcional)"
                  placeholder="Se genera automáticamente si lo dejas vacío"
                  forceUppercase
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => {
                    field.handleChange(event.target.value);
                    clearFieldErrors("folio");
                  }}
                  onBlur={field.handleBlur}
                  error={getError("folio")}
                  className={COMPACT_FIELD_CLS}
                />
              )}
            </form.Field>

            <form.Field name="fecha_vencimiento">
              {(field) => (
                <FormInput
                  label="Fecha de vencimiento (opcional)"
                  type="date"
                  name={field.name}
                  value={field.state.value}
                  onChange={(event) => {
                    field.handleChange(event.target.value);
                    clearFieldErrors("fecha_vencimiento");
                  }}
                  onBlur={field.handleBlur}
                  error={getError("fecha_vencimiento")}
                  className={COMPACT_FIELD_CLS}
                />
              )}
            </form.Field>
          </div>
        </FormSection>

        {/* Subtotal, descuento, impuestos y total, con la guía del total esperado. */}
        <FormSection title="Importes">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-x-4 gap-y-3">
            <form.Field name="subtotal">
              {(field) => (
                <MoneyInput
                  allowNegative
                  label="Subtotal *"
                  placeholder="0.00"
                  leading={amountPrefix}
                  className={amountClass}
                  name={field.name}
                  value={field.state.value}
                  onValueChange={(raw) => {
                    field.handleChange(raw);
                    clearFieldErrors("subtotal");
                  }}
                  onBlur={field.handleBlur}
                  error={getError("subtotal")}
                />
              )}
            </form.Field>

            <form.Field name="descuento">
              {(field) => (
                <MoneyInput
                  allowNegative
                  label="Descuento"
                  placeholder="0.00"
                  leading={amountPrefix}
                  className={amountClass}
                  name={field.name}
                  value={field.state.value}
                  onValueChange={(raw) => {
                    field.handleChange(raw);
                    clearFieldErrors("descuento");
                  }}
                  onBlur={field.handleBlur}
                  error={getError("descuento")}
                />
              )}
            </form.Field>

            <form.Field name="impuestos">
              {(field) => (
                <MoneyInput
                  allowNegative
                  label="Impuestos"
                  placeholder="0.00"
                  leading={amountPrefix}
                  className={amountClass}
                  name={field.name}
                  value={field.state.value}
                  onValueChange={(raw) => {
                    field.handleChange(raw);
                    clearFieldErrors("impuestos");
                  }}
                  onBlur={field.handleBlur}
                  error={getError("impuestos")}
                />
              )}
            </form.Field>

            <form.Field name="total">
              {(field) => (
                <MoneyInput
                  allowNegative
                  label="Total *"
                  placeholder="0.00"
                  leading={amountPrefix}
                  className={amountClass}
                  name={field.name}
                  value={field.state.value}
                  onValueChange={(raw) => {
                    field.handleChange(raw);
                    clearFieldErrors("total");
                  }}
                  onBlur={field.handleBlur}
                  error={getError("total")}
                />
              )}
            </form.Field>
          </div>

          {expectedTotalCents !== null && (
            <div className="-mt-1 flex items-center justify-end gap-2 text-[11px]">
              <span
                className={
                  totalMatches
                    ? "text-slate-500 dark:text-slate-400"
                    : "text-amber-600 dark:text-amber-400 font-medium"
                }
              >
                Total esperado:{" "}
                {formatCurrency(
                  expectedTotalCents / 100,
                  monedaCodigo,
                )}
              </span>
              {!totalMatches && expectedTotalSubmittable && (
                <button
                  type="button"
                  onClick={applyExpectedTotal}
                  className="rounded-md border border-sky-200 px-2 py-0.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 dark:border-sky-700 dark:text-sky-300 dark:hover:bg-sky-500/10 transition-colors cursor-pointer"
                >
                  Usar
                </button>
              )}
            </div>
          )}
        </FormSection>

        <FormSection title="Referencia y notas">
          <form.Field name="referencia">
            {(field) => (
              <FormInput
                label="Referencia (opcional)"
                placeholder="Ej. PENDIENTE-JULIO"
                forceUppercase
                name={field.name}
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  clearFieldErrors("referencia");
                }}
                onBlur={field.handleBlur}
                error={getError("referencia")}
                className={COMPACT_FIELD_CLS}
              />
            )}
          </form.Field>

          <form.Field name="observaciones">
            {(field) => (
              <FormTextarea
                label="Observaciones (opcional)"
                rows={2}
                placeholder="Notas de la factura pendiente por cobrar"
                name={field.name}
                value={field.state.value}
                onChange={(event) => {
                  field.handleChange(event.target.value);
                  clearFieldErrors("observaciones");
                }}
                onBlur={field.handleBlur}
                error={getError("observaciones")}
                className={COMPACT_FIELD_CLS}
              />
            )}
          </form.Field>
        </FormSection>
      </fieldset>

      {isBlocked && (
        <div className="pt-5">
          <PendingCreateNotice
            id={PENDING_NOTE_ID}
            documento="factura"
            isRetrying={pendingCreate.isRetrying}
            lastAttempt={pendingCreate.lastAttempt}
            hint={pendingCreate.hint}
            // Al reabrir el diálogo el formulario arranca vacío: lo pendiente se
            // nombra aquí.
            summary={
              pendingCreate.pendingMeta
                ? describeRegisterPendingInvoiceSubmission(pendingCreate.pendingMeta)
                : null
            }
            onRetry={retryPendingCreate}
          />
        </div>
      )}

      {/* ── Acciones ───────────────────────────────────────────────────── */}
      <div className="flex items-center justify-end gap-3 pt-5">
        <FormCancelButton
          onClick={() => {
            // Mismo candado que `handleReset`: durante un envío no se limpia nada.
            if (submitLockRef.current || isBlocked) return;
            handleReset();
            setSelectedPedido(null);
            setPedidoSinImportes(false);
          }}
          disabled={isPending || isBlocked}
        />
        <FormSubmitButton
          isPending={isPending}
          disabled={isBlocked}
          aria-describedby={isBlocked ? PENDING_NOTE_ID : undefined}
          loadingLabel="Creando cuenta por cobrar..."
        >
          Crear cuenta por cobrar
        </FormSubmitButton>
      </div>
    </form>
  );
}

/**
 * Punto de entrada renderizado como `actionButton` de la tabla de CxC. Es
 * autónomo: controla su propio estado de apertura. Encabezado, botón "Cerrar"
 * y candado con el formato del alta de Facturación (`CreateInvoiceDialog`); el
 * ancho es el de los formularios por secciones.
 */
export const RegisterPendingInvoiceDialog = () => {
  const [isOpen, setIsOpen] = useState(false);
  const queryClient = useQueryClient();
  // Candado del envío (ver `useRegisterPendingInvoiceForm`): se toma al enviar,
  // ANTES de la validación, así que el diálogo no se cierra (X, "Cerrar", Esc)
  // desde el primer frame. El alta crea factura, CxC y póliza; cerrar a medias
  // escondería su resultado. Se lee en el handler, no en render. La mutación en
  // vuelo (`isMutating`) cubre además un remontaje del diálogo.
  const submitLockRef = useRef(false);
  // El alta pendiente (EC-1110) vive aquí, fuera del contenido del diálogo, que
  // se desmonta al cerrar: este componente es el botón y sigue montado.
  const pendingCreate = useRegisterPendingInvoicePendingCreate({ onDone: () => setIsOpen(false) });

  const handleOpenChange = (next: boolean) => {
    const registering =
      submitLockRef.current ||
      queryClient.isMutating({ mutationKey: registerPendingInvoiceMutationKey }) > 0;
    if (!next && registering) return;
    setIsOpen(next);
  };

  return (
    <MainDialog
      title={
        <DialogHeader
          title="Nueva cuenta por cobrar"
          subtitle="Registra una factura pendiente y su cuenta por cobrar"
          statusColor="sky"
        />
      }
      open={isOpen}
      onOpenChange={handleOpenChange}
      maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
      showCloseButton={true}
      trigger={
        <Button variant="primary" rounded="full" onClick={() => setIsOpen(true)}>
          + Nueva CxC
        </Button>
      }
    >
      {isOpen && (
        <RegisterPendingInvoiceForm
          onClose={() => setIsOpen(false)}
          submitLockRef={submitLockRef}
          pendingCreate={pendingCreate}
        />
      )}
    </MainDialog>
  );
};
