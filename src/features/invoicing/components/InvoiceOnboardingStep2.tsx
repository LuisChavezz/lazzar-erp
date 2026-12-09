"use client";

import type { RefObject } from "react";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { StaleDataReloadNotice } from "@/src/components/StaleDataReloadNotice";
import type { StaleDataReloadState } from "@/src/utils/staleDataReload";
import { FormSecondaryButton, FormSubmitButton } from "@/src/components/FormButtons";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { formatCurrency, safeParseAmount } from "@/src/utils/formatCurrency";
import { useCurrencies } from "@/src/features/currency/hooks/useCurrencies";
import { findCurrency } from "@/src/features/currency/utils/currencyLookup";
import type { Invoice } from "../interfaces/invoice.interface";
import { useInvoiceOnboardingStep2 } from "../hooks/useInvoiceOnboardingStep2";
import type { InvoicePendingCreate } from "../hooks/useCreateInvoiceFromOnboarding";

/** Aviso del alta pendiente; lo nombran los botones que bloquea. */
export const INVOICE_PENDING_NOTE_ID = "factura-sin-respuesta-note";
import { formatCentavos } from "../utils/invoiceEstimate";
import { InvoiceTallaLinesTable } from "./InvoiceTallaLinesTable";

interface InvoiceOnboardingStep2Props {
  pedidoId: number;
  /** PK de la moneda del pedido (`PedidoListItem.moneda`): la factura nace en ella. */
  monedaId: number;
  onBack: () => void;
  /** Candado del envío, del diálogo (ver `useInvoiceOnboardingStep2`). */
  submitLockRef: RefObject<boolean>;
  /** El alta pendiente de `InvoiceList` (`useInvoicePendingCreate`, EC-1082). */
  pendingCreate: InvoicePendingCreate;
}

/**
 * Aviso tras el `400` de pendientes (otra factura tomó piezas). "Se
 * actualizaron" solo cuando de verdad llegó una lectura nueva; mientras tanto
 * no se puede enviar.
 */
const RELOAD_COPY: Record<Exclude<StaleDataReloadState, "idle">, string> = {
  updating:
    "Otra factura tomó parte de estas piezas mientras capturabas. Actualizando los pendientes…",
  updated:
    "Otra factura tomó parte de estas piezas mientras capturabas. Los pendientes se actualizaron y las cantidades se ajustaron; revisa y vuelve a intentar.",
  failed:
    "Otra factura tomó parte de estas piezas mientras capturabas y no se pudieron actualizar los pendientes. Tu captura sigue aquí.",
};

/**
 * Paso 2 de "Nueva Factura": piezas por talla del pedido elegido.
 *
 * Crea UNA factura parcial en Borrador con lo capturado. El pedido puede
 * facturarse en varias parcialidades: lo ya facturado (Borrador incluido) se
 * descuenta de lo pendiente que devuelve el onboarding. Tras crearla se muestran
 * el folio y los importes REALES de la respuesta (la estimación es solo guía).
 */
export function InvoiceOnboardingStep2({
  pedidoId,
  monedaId,
  onBack,
  submitLockRef,
  pendingCreate,
}: InvoiceOnboardingStep2Props) {
  const step = useInvoiceOnboardingStep2(pedidoId, submitLockRef, pendingCreate);
  const { onboarding, data } = step;
  // El GET del onboarding no trae la moneda; se resuelve la del pedido en el
  // catálogo (en caché). Mientras carga o si no aparece, el estimado va sin
  // símbolo en vez de suponer pesos.
  const { data: currencies } = useCurrencies();
  const monedaCodigo = findCurrency(currencies, monedaId)?.codigo_iso ?? null;

  if (step.createdInvoice) {
    return <InvoiceCreatedSummary invoice={step.createdInvoice} />;
  }

  if (onboarding.isLoading) {
    return <Loader title="Cargando piezas" message="Obteniendo lo pendiente por facturar..." />;
  }

  // Si las piezas nunca cargaron, si falló la lectura fresca de esta apertura
  // (aunque haya copia en caché) o si el pedido ya no existe. Después, un
  // refetch fallido conserva la captura y avisa por toast.
  if (
    onboarding.isNotFound ||
    onboarding.isInitialError ||
    onboarding.isOpeningReadError ||
    !data
  ) {
    return (
      <div className="space-y-4">
        <ErrorState
          title="No se pudieron cargar las piezas del pedido"
          message={
            onboarding.isNotFound
              ? "El pedido no existe o no pertenece a tu empresa."
              : extractErrorMessage(onboarding.error, "Intenta de nuevo.")
          }
        />
        <div className="flex justify-start">
          <FormSecondaryButton label="Regresar" onClick={onBack} />
        </div>
      </div>
    );
  }

  const pedidoLabel = data.pedido_folio ?? `#${data.pedido}`;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[1.3fr_1fr_1fr_1fr] gap-2">
        <div className="rounded-xl bg-slate-50 dark:bg-white/5 px-3 py-2">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Pedido</p>
          <p className="font-mono text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
            {pedidoLabel}
          </p>
        </div>
        <PiezasStat label="Pedidas" value={data.total_piezas_pedidas} />
        <PiezasStat label="Ya facturadas" value={data.total_piezas_facturadas} hint="Incluye Borrador" />
        <PiezasStat label="Por facturar" value={data.total_piezas_pendientes} accent />
      </div>

      {!step.hasPending && (
        <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          Este pedido no tiene piezas pendientes por facturar. Elige otro pedido.
        </div>
      )}

      <StaleDataReloadNotice
        state={step.reloadState}
        copy={RELOAD_COPY}
        onRetry={() => void step.reloadData()}
        onDismiss={step.dismissReloadNotice}
      />

      <InvoiceTallaLinesTable
        tallas={step.tallas}
        monedaCodigo={monedaCodigo}
        quantities={step.quantities}
        facturablesCount={step.facturablesCount}
        disabled={step.isPending || onboarding.isFetching || step.isBlocked}
        onQuantityChange={step.setQuantity}
        onFillAll={step.fillAllPending}
        onClearAll={step.clearAll}
      />

      {step.hasPending && (
        <div className="rounded-xl border border-slate-200 dark:border-white/10 px-4 py-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Importes estimados
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {step.estimate.piezas} pzas · IVA {data.porcentaje_impuesto}%
            </p>
          </div>
          <dl className="mt-2 grid grid-cols-3 items-end gap-2 tabular-nums">
            <EstimateField label="Subtotal" value={formatCentavos(step.estimate.subtotalCentavos, monedaCodigo)} />
            <EstimateField label="IVA" value={formatCentavos(step.estimate.impuestoCentavos, monedaCodigo)} />
            <EstimateField label="Total" value={formatCentavos(step.estimate.totalCentavos, monedaCodigo)} strong />
          </dl>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Estimación con el precio sin IVA de cada talla; los importes definitivos los calcula
            el sistema al crear la factura.
          </p>
        </div>
      )}

      {step.errorMessages.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-900/20 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 space-y-1"
        >
          {step.errorMessages.map((message, index) => (
            <p key={index}>{message}</p>
          ))}
        </div>
      )}

      {/* Sin respuesta del servidor: no se edita ni se crea otra factura hasta
          que «Reintentar envío» tenga una respuesta definitiva. */}
      {step.isBlocked && (
        <PendingCreateNotice
          id={INVOICE_PENDING_NOTE_ID}
          documento="factura"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={step.retryPendingCreate}
        />
      )}

      <div className="flex justify-between pt-2">
        {/* Ni a media petición ni sin respuesta confirmada: volver a capturar
            permitiría reenviar la misma factura con otra clave. */}
        <FormSecondaryButton
          label="Regresar"
          onClick={() => {
            if (step.isPending || step.isBlocked) return;
            onBack();
          }}
          disabled={step.isPending || step.isBlocked}
          aria-describedby={step.isBlocked ? INVOICE_PENDING_NOTE_ID : undefined}
        />
        <FormSubmitButton
          isPending={step.isPending}
          loadingLabel="Creando factura..."
          disabled={!step.hasPending || !step.canSubmit}
          aria-describedby={step.isBlocked ? INVOICE_PENDING_NOTE_ID : undefined}
          onClick={(event) => {
            event.preventDefault();
            step.submit();
          }}
        >
          Crear factura
        </FormSubmitButton>
      </div>
    </div>
  );
}

function PiezasStat({
  label,
  value,
  hint,
  accent = false,
}: {
  label: string;
  value: number;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-xl px-3 py-2 ${
        accent ? "bg-sky-50 dark:bg-sky-500/10" : "bg-slate-50 dark:bg-white/5"
      }`}
      title={hint}
    >
      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p
        className={`text-lg font-semibold leading-tight tabular-nums ${
          accent ? "text-sky-700 dark:text-sky-300" : "text-slate-800 dark:text-slate-100"
        }`}
      >
        {value} <span className="text-xs font-normal text-slate-500 dark:text-slate-400">pzas</span>
      </p>
    </div>
  );
}

function EstimateField({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "text-right" : undefined}>
      <dt className="text-[11px] text-slate-500 dark:text-slate-400">{label}</dt>
      <dd
        className={
          strong
            ? "text-xl font-bold text-slate-900 dark:text-white"
            : "text-sm text-slate-700 dark:text-slate-200"
        }
      >
        {value}
      </dd>
    </div>
  );
}

/** Resultado: folio e importes REALES de la factura creada (respuesta del POST). */
function InvoiceCreatedSummary({ invoice }: { invoice: Invoice }) {
  const money = (value: string) =>
    formatCurrency(safeParseAmount(value), invoice.moneda_nombre);
  const piezas = invoice.factura_detalles.reduce(
    (sum, detalle) => sum + safeParseAmount(detalle.cantidad),
    0,
  );

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 px-4 py-3">
        <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">
          Factura <span className="font-mono">{invoice.folio}</span> creada como Borrador
        </p>
        <p className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-400">
          {piezas} pzas de {invoice.cliente_nombre}. Si al pedido le quedan piezas, puedes
          facturarlas en otra factura.
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 dark:border-white/10 px-4 py-3 text-sm tabular-nums">
        <EstimateField label="Subtotal" value={money(invoice.subtotal)} />
        <EstimateField label="IVA" value={money(invoice.impuestos)} />
        <EstimateField label="Total" value={money(invoice.total)} strong />
      </dl>
      {/* Sin botón propio de cierre: el pie "Cerrar" de `MainDialog` ya lo es. */}
    </div>
  );
}
