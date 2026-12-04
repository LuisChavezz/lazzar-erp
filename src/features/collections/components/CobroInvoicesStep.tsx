"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Button } from "@/src/components/Button";
import { DocumentSelectionList } from "@/src/components/DocumentSelectionList";
import { FormSecondaryButton } from "@/src/components/FormButtons";
import { ItemPickerButton } from "@/src/components/ItemPickerButton";
import { Loader } from "@/src/components/Loader";
import { MainDialog } from "@/src/components/MainDialog";
import { SingleSelectPickerDialogContent } from "@/src/components/SingleSelectPickerDialogContent";
import { InfoIcon } from "@/src/components/Icons";
import { formatShortDate } from "@/src/utils/formatDate";
import { deriveDocumentSelection, readFailedAfterMount } from "@/src/utils/documentSelection";
import {
  FINANCE_READ_REASONS,
  financeSectionReadPermissions,
} from "@/src/constants/financePermissions";
import { financeReadBlockReason, getFinanceReadState } from "@/src/utils/financeRead";
import { useAccountingCustomers } from "@/src/features/accounting-customers/hooks/useAccountingCustomers";
import type { AccountingCustomer } from "@/src/features/accounting-customers/interfaces/accounting-customer.interface";
import { useCuentasPorCobrar } from "@/src/features/accounts-receivable/hooks/useCuentasPorCobrar";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { customerLabel } from "../hooks/useCreateCobroForm";
import { isCxcEstatusCobrable } from "../hooks/useCobrableCxcs";
import { getCxcCobroEligibility } from "../utils/cxcCobroEligibility";
import { getCobroStepCxcBlockReason } from "../utils/cobroWizard";
import { formatCobroAmount } from "../utils/collection.utils";

/** Lo que el Paso 1 decidió: el cliente y las CxC elegidas (copias vistas). */
export interface CobroInvoicesSelection {
  cliente: { id: number; label: string } | null;
  cuentas: CuentaPorCobrar[];
}

interface CobroInvoicesStepProps {
  selection: CobroInvoicesSelection;
  onChange: (selection: CobroInvoicesSelection) => void;
  /**
   * Avanza con las filas VIGENTES de las CxC elegidas, en el orden de elección;
   * con `[]` ("Continuar sin facturas") el Paso 2 solo guarda un borrador.
   */
  onContinue: (cuentas: CuentaPorCobrar[]) => void;
  /**
   * Id del aviso que impide avanzar (un alta sin respuesta, EC-1030): con él,
   * "Continuar" y "Continuar sin facturas" quedan deshabilitados y lo nombran.
   */
  blockedBy?: string;
}

const cxcLabel = (cuenta: Pick<CuentaPorCobrar, "id" | "factura_folio">) =>
  cuenta.factura_folio || `CxC #${cuenta.id}`;

/**
 * Paso 1 ("Facturas") del alta de cobro: el cliente y las cuentas por cobrar que
 * cubre. Cambiar de cliente descarta las elegidas. Las que el CFDI de su factura
 * no deja cobrar se ven deshabilitadas con su motivo (como hoy); la primera CxC
 * elegida fija la moneda del cobro (por id) y las de otra moneda también se
 * deshabilitan. "Continuar sin facturas" lleva al Paso 2 para guardar un
 * borrador vacío: el backend exige la cuenta bancaria aun sin líneas, y la
 * cuenta se elige allá.
 */
export function CobroInvoicesStep({ selection, onChange, onContinue, blockedBy }: CobroInvoicesStepProps) {
  // El catálogo de clientes es de otra sección (EC-734): sin permiso no se pide.
  const { data: session, status: sessionStatus } = useSession();
  const customersRead = getFinanceReadState(
    session?.user,
    sessionStatus,
    financeSectionReadPermissions("accountingCustomers"),
  );
  const customersBlockReason = financeReadBlockReason(
    customersRead,
    FINANCE_READ_REASONS.accountingCustomers,
  );
  const { customers, isLoading, isInitialError } = useAccountingCustomers({
    enabled: customersRead.canRead,
  });
  const [isCustomerPickerOpen, setIsCustomerPickerOpen] = useState(false);

  if (customersRead.isSessionLoading || isLoading) {
    return <Loader className="py-12" title="Cargando datos" message="Cargando clientes..." />;
  }

  if (isInitialError) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          No se pudo cargar el catálogo de clientes
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          Revisa tu conexión e intenta abrir el diálogo de nuevo.
        </p>
      </div>
    );
  }

  // `clientes-contabilidad/` ya devuelve solo activos; se filtra de nuevo por si acaso.
  const activeCustomers = customers.filter((customer) => customer.activo);
  if (customersRead.canRead && activeCustomers.length === 0) {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-white/5 p-8">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <InfoIcon className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">Faltan configuraciones</h3>
            <p className="text-sm text-slate-500 mt-1">
              Para registrar un cobro primero se necesitan clientes activos.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const clienteId = selection.cliente?.id ?? 0;
  const selectedCustomer = activeCustomers.find((customer) => customer.id === clienteId);

  const chooseCustomer = (customer: AccountingCustomer) => {
    if (customer.id !== clienteId) {
      onChange({ cliente: { id: customer.id, label: customerLabel(customer) }, cuentas: [] });
    }
    setIsCustomerPickerOpen(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <ItemPickerButton
          label="Cliente"
          placeholder="Seleccionar cliente..."
          selectedLabel={selection.cliente?.label ?? null}
          onClick={() => setIsCustomerPickerOpen(true)}
          disabled={customersBlockReason !== null}
        />
        {customersBlockReason && (
          <p className="mt-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            {customersBlockReason}
          </p>
        )}
      </div>

      {clienteId > 0 ? (
        // Se remonta al cambiar de cliente: la lista se relee al abrir.
        <CustomerReceivables
          key={clienteId}
          clienteId={clienteId}
          selected={selection.cuentas}
          onSelect={(cuentas) => onChange({ ...selection, cuentas })}
          onContinue={onContinue}
          blockedBy={blockedBy}
        />
      ) : (
        <div className="flex items-center justify-between gap-3 pt-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Elige el cliente para ver sus facturas con saldo por cobrar.
          </p>
          <Button variant="primary" disabled>
            Continuar
          </Button>
        </div>
      )}

      {/* Selector apilado encima del paso, que sigue montado detrás. */}
      <MainDialog
        open={isCustomerPickerOpen}
        onOpenChange={setIsCustomerPickerOpen}
        title=""
        maxWidth="640px"
        showCloseButton={false}
      >
        {/* Se monta solo abierto: la selección tentativa arranca en el cliente vigente. */}
        {isCustomerPickerOpen && (
          <SingleSelectPickerDialogContent
            title="Seleccionar Cliente"
            subtitle="Cambiar de cliente descarta las facturas elegidas"
            statusColor="emerald"
            items={activeCustomers}
            searchPlaceholder="Buscar por razón social, nombre, RFC o correo..."
            filterPredicate={(customer, term) =>
              `${customer.razon_social} ${customer.nombre} ${customer.rfc ?? ""} ${customer.correo ?? ""}`
                .toLowerCase()
                .includes(term)
            }
            getKey={(customer) => customer.id}
            selectedKey={selectedCustomer?.id ?? null}
            pinSelected
            emptyMessage="No hay clientes activos."
            noResultsMessage="No se encontraron clientes"
            renderContent={(customer) => (
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                  {customerLabel(customer)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {[customer.nombre, customer.rfc].filter(Boolean).join(" · ")}
                </p>
              </div>
            )}
            onConfirm={chooseCustomer}
            onCancel={() => setIsCustomerPickerOpen(false)}
          />
        )}
      </MainDialog>
    </div>
  );
}

/**
 * CxC Pendiente/Parcial con saldo del cliente, en TODAS las monedas, RELEÍDAS
 * al abrir el paso: el importe de cada línea se siembra con el saldo. Si esa
 * relectura falla, se muestra el error en vez de la copia en caché.
 */
function CustomerReceivables({
  clienteId,
  selected,
  onSelect,
  onContinue,
  blockedBy,
}: {
  clienteId: number;
  selected: CuentaPorCobrar[];
  onSelect: (cuentas: CuentaPorCobrar[]) => void;
  onContinue: (cuentas: CuentaPorCobrar[]) => void;
  blockedBy?: string;
}) {
  const {
    cuentas,
    isLoading,
    isInitialError,
    isFetchedAfterMount,
    errorUpdatedAt,
    dataUpdatedAt,
    isFetching,
    refetch,
  } = useCuentasPorCobrar(
    { cliente: clienteId, saldo_pendiente: true },
    { refetchOnMount: "always" },
  );
  const isError =
    isInitialError || readFailedAfterMount({ isFetchedAfterMount, errorUpdatedAt, dataUpdatedAt });
  // `saldo_pendiente=true` ya excluye las canceladas; esto es la red de siempre.
  const items = cuentas.filter((cuenta) => isCxcEstatusCobrable(cuenta.estatus));

  // Hasta que termina la relectura al abrir no se avanza: se sembraría el saldo
  // de la copia en caché.
  const isRefreshing = !isFetchedAfterMount;
  const selection = deriveDocumentSelection({
    items,
    selected,
    getKey: (cuenta) => cuenta.id,
    isLoading,
    isError,
    isRefreshing,
  });
  // Los candados de moneda y sucursal salen de lo ELEGIDO (la primera), no de la lista.
  const lock = selected[0] ?? null;
  const blockReason = (cuenta: CuentaPorCobrar) => getCobroStepCxcBlockReason(cuenta, lock);
  const canContinue =
    !blockedBy &&
    selection.isReady &&
    selection.current.length > 0 &&
    selection.gone.length === 0 &&
    selection.current.every((cuenta) => blockReason(cuenta) === null);

  const goneMessage =
    selection.gone.length === 0
      ? null
      : selection.gone.length === 1
        ? `La factura ${cxcLabel(selection.gone[0])} ya no tiene saldo por cobrar: quítala para continuar.`
        : `Las facturas ${selection.gone.map(cxcLabel).join(", ")} ya no tienen saldo por cobrar: quítalas para continuar.`;
  // Una elegida que dejó de admitir el cobro (su CFDI se canceló) se dice aquí:
  // su fila queda deshabilitada y sin marcar.
  const blockedSelected = selection.current.filter((cuenta) => blockReason(cuenta) !== null);

  return (
    <>
      <DocumentSelectionList<CuentaPorCobrar, number>
        mode="multiple"
        items={items}
        isLoading={isLoading}
        isError={isError}
        isRetrying={isFetching}
        onRetry={() => void refetch()}
        loadingTitle="Cargando cuentas por cobrar"
        loadingMessage="Obteniendo las facturas pendientes del cliente..."
        errorTitle="No se pudieron cargar las cuentas por cobrar"
        errorMessage="Vuelve a intentarlo para elegir las facturas."
        selected={selected}
        onChange={onSelect}
        getKey={(cuenta) => cuenta.id}
        searchPlaceholder="Buscar por folio de factura..."
        filterPredicate={(cuenta, term) =>
          (cuenta.factura_folio ?? "").toLowerCase().includes(term) || String(cuenta.id).includes(term)
        }
        emptyMessage="Este cliente no tiene cuentas por cobrar pendientes."
        noResultsMessage="No se encontraron cuentas por cobrar"
        getItemDisabledReason={blockReason}
        renderContent={(cuenta) => <CxcOption cuenta={cuenta} />}
        goneMessage={goneMessage}
      />
      {blockedSelected.length > 0 && (
        <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {`${blockedSelected.map(cxcLabel).join(", ")} ya no admite${blockedSelected.length > 1 ? "n" : ""} el cobro: quítala${blockedSelected.length > 1 ? "s" : ""} para continuar.`}
        </p>
      )}
      {(selection.gone.length > 0 || blockedSelected.length > 0) && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="secondary"
            rounded="full"
            onClick={() =>
              onSelect(selection.current.filter((cuenta) => blockReason(cuenta) === null))
            }
          >
            Quitar las que ya no aplican
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {isRefreshing && !isLoading && !isError
            ? "Actualizando los saldos..."
            : selection.current.length > 0
            ? `${selection.current.length} ${selection.current.length === 1 ? "factura elegida" : "facturas elegidas"}${
                lock?.moneda_codigo ? ` · ${lock.moneda_codigo}` : ""
              }${lock?.sucursal_nombre ? ` · ${lock.sucursal_nombre}` : ""}`
            : "Elige las facturas que cubre el cobro; todas en la misma moneda y sucursal."}
        </p>
        <div className="flex items-center gap-3">
          {/* Sin facturas, el Paso 2 solo guarda un borrador (con su cuenta). */}
          <FormSecondaryButton
            label="Continuar sin facturas"
            onClick={() => onContinue([])}
            disabled={blockedBy !== undefined || selected.length > 0 || !selection.isReady}
            aria-describedby={blockedBy}
          />
          <Button
            variant="primary"
            disabled={!canContinue}
            aria-describedby={blockedBy}
            onClick={() => {
              if (canContinue) onContinue(selection.current);
            }}
          >
            Continuar
          </Button>
        </div>
      </div>
    </>
  );
}

function CxcOption({ cuenta }: { cuenta: CuentaPorCobrar }) {
  const eligibility = getCxcCobroEligibility(cuenta);
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
          {cxcLabel(cuenta)}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {/* `timeZone: "UTC"`: fecha-calendario "YYYY-MM-DD". */}
          {cuenta.estatus} · Vence {formatShortDate(cuenta.fecha_vencimiento, { timeZone: "UTC" })}
          {cuenta.sucursal_nombre ? ` · ${cuenta.sucursal_nombre}` : ""}
        </p>
        {/* Timbrado pendiente: se puede elegir, pero el cobro solo se guarda
            como borrador hasta que se confirme. */}
        {eligibility.kind === "draftOnly" && (
          <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
            {eligibility.reason}
          </p>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[11px] text-slate-400 dark:text-slate-500">Saldo</p>
        <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-white">
          {formatCobroAmount(cuenta.saldo, cuenta.moneda_codigo || null)}
        </p>
      </div>
    </div>
  );
}
