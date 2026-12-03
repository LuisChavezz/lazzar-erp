"use client";

import { Button } from "@/src/components/Button";
import { Loader } from "@/src/components/Loader";
import { SearchableSelectList } from "@/src/components/SearchableSelectList";
import { renderRadioIndicator } from "@/src/components/RadioIndicator";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { formatShortDate } from "@/src/utils/formatDate";
import { readFailedAfterMount } from "@/src/features/accounts-receivable/utils/accounts-receivable.utils";
import { useCuentasPorCobrar } from "@/src/features/accounts-receivable/hooks/useCuentasPorCobrar";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import {
  getCreditNoteCxcEligibility,
  getCreditNoteCxcSelectionBlockReason,
} from "../utils/creditNoteCxcEligibility";
import { useCreditNoteInvoice } from "../hooks/useCreditNoteInvoice";
import { getCreditNoteInvoiceGate, getCreditNoteInvoiceState } from "../utils/creditNoteInvoiceGate";
import { canContinueFromInvoiceStep, resolveSelectedCuenta } from "../utils/creditNoteWizard";

interface CreditNoteInvoiceStepProps {
  /** La cuenta por cobrar elegida, o `null`. Se vuelve a leer de la lista vigente. */
  selected: CuentaPorCobrar | null;
  onSelect: (cuenta: CuentaPorCobrar | null) => void;
  /** Avanza con la fila VIGENTE de la elegida (`resolveSelectedCuenta`). */
  onContinue: (cuenta: CuentaPorCobrar) => void;
}

/**
 * Paso 1 ("Factura") del alta de nota de crédito: la factura a acreditar.
 *
 * Trabaja sobre CUENTAS POR COBRAR y no sobre el listado de facturas: el renglón
 * de CxC trae de una sola consulta todo lo que la nota necesita (`factura_id`,
 * `factura_folio`, `cliente`, `moneda_codigo`, el `saldo` que es el techo del
 * total) y el estado del CFDI de su factura (`factura_cfdi_*`, `cobrable`,
 * `motivo_no_cobrable`; nucleo-erp#1187 y #1328). Las que no admiten la nota se
 * muestran deshabilitadas con su motivo (`getCreditNoteCxcEligibility`); las de
 * timbrado pendiente se eligen con el aviso de que solo admiten borrador.
 *
 * `saldo_pendiente: true` deja las CxC con saldo y no canceladas. Se vuelve a
 * pedir al abrir (`refetchOnMount: "always"`): la factura pudo cancelarse en otra
 * sesión. Si ese refresco FALLA se muestra el error en vez de la copia en caché
 * (`readFailedAfterMount`) y no se avanza: no se elige con datos viejos. La
 * elegida se resuelve contra la lista vigente (`resolveSelectedCuenta`): si ya
 * no aparece, no se avanza; si cambió, el Paso 2 recibe la fila nueva.
 *
 * Al elegir, la factura se lee FRESCA (`useCreditNoteInvoice`) y su estado
 * decide si se puede continuar (`canContinueFromInvoiceStep`). El Paso 2 la
 * vuelve a usar para decidir si se emite.
 */
export function CreditNoteInvoiceStep({ selected, onSelect, onContinue }: CreditNoteInvoiceStepProps) {
  const {
    cuentas,
    isLoading,
    isInitialError,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
    isFetching,
    refetch,
  } = useCuentasPorCobrar({ saldo_pendiente: true }, { refetchOnMount: "always" });
  const isError =
    isInitialError || readFailedAfterMount({ isFetchedAfterMount, errorUpdatedAt, dataUpdatedAt });

  // La fila VIGENTE de la elegida: decide si se avanza y es la que llega al Paso 2.
  const current = isLoading || isError ? null : resolveSelectedCuenta(cuentas, selected?.factura_id);
  // Ya no aparece en la lista cargada (sin saldo, cancelada): se dice, y no se avanza.
  const selectedGone = selected !== null && !isLoading && !isError && current === null;

  const { refetch: refetchInvoice, ...invoiceRead } = useCreditNoteInvoice(
    selected ? selected.factura_id : null,
  );
  const invoiceState = getCreditNoteInvoiceState(invoiceRead);
  const gate = getCreditNoteInvoiceGate(invoiceState, selected?.factura_folio ?? null);
  const selectionBlockReason = current ? getCreditNoteCxcSelectionBlockReason(current) : null;
  const canContinue = canContinueFromInvoiceStep({
    cuenta: current,
    listError: isError,
    selectionBlockReason,
    draftBlockReason: gate.draftBlockReason,
  });
  // Lo que no impide avanzar pero sí emitir (timbrado pendiente, lectura fallida).
  const emitOnlyReason =
    selected && gate.draftBlockReason === null && invoiceState.status !== "checking"
      ? gate.emitBlockReason
      : null;

  return (
    <div className="flex flex-col gap-4">
      {isLoading ? (
        <Loader title="Cargando facturas" message="Obteniendo las facturas con saldo por cobrar..." />
      ) : isError ? (
        <SectionErrorNotice
          title="No se pudieron cargar las facturas por cobrar"
          message="Vuelve a intentarlo para elegir la factura."
          onRetry={() => void refetch()}
          isRetrying={isFetching}
        />
      ) : (
        <SearchableSelectList<CuentaPorCobrar>
          items={cuentas}
          searchPlaceholder="Buscar por folio de factura o cliente..."
          filterPredicate={(cuenta, term) =>
            (cuenta.factura_folio ?? "").toLowerCase().includes(term) ||
            (cuenta.cliente_nombre ?? "").toLowerCase().includes(term)
          }
          getKey={(cuenta) => cuenta.factura_id}
          isSelected={(cuenta) => cuenta.factura_id === selected?.factura_id}
          onSelect={(cuenta) =>
            onSelect(cuenta.factura_id === selected?.factura_id ? null : cuenta)
          }
          emptyMessage="No hay facturas con saldo por cobrar."
          noResultsMessage="No se encontraron facturas"
          renderIndicator={renderRadioIndicator}
          pinSelected
          getItemDisabledReason={getCreditNoteCxcSelectionBlockReason}
          renderContent={(cuenta) => <CxcOption cuenta={cuenta} />}
        />
      )}

      {selectedGone && (
        <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {`La factura ${selected.factura_folio || `#${selected.factura_id}`} ya no aparece entre las facturas con saldo por cobrar: elige otra.`}
        </p>
      )}

      {/* Estado de la factura elegida, leída fresca. */}
      {selected && invoiceRead.isInitialError && (
        <SectionErrorNotice
          title="No se pudo consultar el estado de la factura"
          message="Puedes continuar y guardar la nota como borrador; para emitirla, vuelve a consultar la factura."
          onRetry={refetchInvoice}
          isRetrying={invoiceRead.isFetching}
        />
      )}
      {selected && gate.draftBlockReason && (
        <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {gate.draftBlockReason}
        </p>
      )}
      {emitOnlyReason && !invoiceRead.isInitialError && (
        <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
          {emitOnlyReason}
        </p>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {current
            ? `Factura elegida: ${current.factura_folio || `#${current.factura_id}`}`
            : "Elige la factura a la que se aplicará la nota de crédito."}
        </p>
        <Button
          variant="primary"
          disabled={!canContinue}
          onClick={() => {
            if (current && canContinue) onContinue(current);
          }}
        >
          Continuar
        </Button>
      </div>
    </div>
  );
}

function CxcOption({ cuenta }: { cuenta: CuentaPorCobrar }) {
  const eligibility = getCreditNoteCxcEligibility(cuenta);
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
          {cuenta.factura_folio || `Factura #${cuenta.factura_id}`}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{cuenta.cliente_nombre}</p>
        <p className="text-xs text-slate-400 dark:text-slate-500 truncate">
          {/* `timeZone: "UTC"`: `fecha_vencimiento` es una fecha-calendario
              "YYYY-MM-DD"; sin esto un navegador al oeste de Greenwich la pinta
              un día antes. Convención de finanzas (CxC/CxP/pólizas). */}
          {cuenta.estatus} · Vence {formatShortDate(cuenta.fecha_vencimiento, { timeZone: "UTC" })}
        </p>
        {/* Timbrado pendiente: se puede elegir, pero la nota solo se guarda como
            borrador hasta que se confirme. */}
        {eligibility.kind === "draftOnly" && (
          <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            {eligibility.reason}
          </p>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[11px] text-slate-400 dark:text-slate-500">Saldo por cobrar</p>
        <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-white">
          {/* En la moneda de la FACTURA; sin ella, sin símbolo. */}
          {formatMoneyValueOrDash(cuenta.saldo, cuenta.moneda_codigo)}
        </p>
        <p className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
          de {formatMoneyValueOrDash(cuenta.total, cuenta.moneda_codigo)}
        </p>
      </div>
    </div>
  );
}
