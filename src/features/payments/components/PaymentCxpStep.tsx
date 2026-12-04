"use client";

import { Button } from "@/src/components/Button";
import { DocumentSelectionList } from "@/src/components/DocumentSelectionList";
import { FormSelect } from "@/src/components/FormSelect";
import { Loader } from "@/src/components/Loader";
import { InfoIcon } from "@/src/components/Icons";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { formatShortDate } from "@/src/utils/formatDate";
import { deriveDocumentSelection } from "@/src/utils/documentSelection";
import { useSuppliers } from "@/src/features/suppliers/hooks/useSuppliers";
import type { CuentaPorPagar } from "@/src/features/accounts-payable/interfaces/accounts-payable.interface";
import { useCuentasPorPagar } from "../hooks/useCuentasPorPagar";
import { sucursalLockFrom } from "@/src/features/branches/utils/sucursalLock";
import { getPaymentCxpBlockReason, paymentCurrencyLock } from "../utils/paymentWizard";

/** Lo que el Paso 1 decidió: el proveedor y las CxP elegidas (copias vistas). */
export interface PaymentCxpSelection {
  proveedor: { id: number; nombre: string } | null;
  cuentas: CuentaPorPagar[];
}

interface PaymentCxpStepProps {
  selection: PaymentCxpSelection;
  onChange: (selection: PaymentCxpSelection) => void;
  /** Avanza con las filas VIGENTES de las CxP elegidas, en el orden de elección. */
  onContinue: (cuentas: CuentaPorPagar[]) => void;
  /**
   * Id del aviso que impide avanzar (un alta sin respuesta, EC-1030): con él,
   * "Continuar" queda deshabilitado y lo nombra en `aria-describedby`.
   */
  blockedBy?: string;
}

const cxpLabel = (cuenta: Pick<CuentaPorPagar, "id" | "factura_proveedor_folio">) =>
  cuenta.factura_proveedor_folio ?? `CxP #${cuenta.id}`;

/**
 * Paso 1 ("Cuentas") del alta de pago: el proveedor y las cuentas por pagar que
 * el pago cubre. Cambiar de proveedor descarta las elegidas. La primera CxP
 * elegida fija la moneda del pago (por id) y su sucursal (EC-874): las de otra
 * moneda o de otra sucursal se ven deshabilitadas con su motivo.
 */
export function PaymentCxpStep({ selection, onChange, onContinue, blockedBy }: PaymentCxpStepProps) {
  const { suppliers, isLoading, isInitialError } = useSuppliers();

  if (isLoading) {
    return <Loader className="py-12" title="Cargando datos" message="Cargando proveedores..." />;
  }

  // Un catálogo caído NO se pinta como catálogo vacío.
  if (isInitialError) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">
          No se pudo cargar el catálogo de proveedores
        </p>
        <p className="text-xs text-red-500 dark:text-red-300 mt-1">
          Revisa tu conexión e intenta abrir el diálogo de nuevo.
        </p>
      </div>
    );
  }

  if (suppliers.length === 0) {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-white/5 p-8">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <InfoIcon className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-semibold text-slate-900 dark:text-white">Faltan configuraciones</h3>
            <p className="text-sm text-slate-500 mt-1">
              Para registrar un pago primero se necesitan proveedores registrados.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const proveedorId = selection.proveedor?.id ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <FormSelect
        label="Proveedor"
        name="proveedor"
        value={String(proveedorId)}
        onChange={(event) => {
          const id = Number(event.target.value);
          if (id === proveedorId) return;
          const supplier = suppliers.find((item) => item.id === id);
          onChange({ proveedor: supplier ? { id, nombre: supplier.nombre } : null, cuentas: [] });
        }}
        className={COMPACT_FIELD_CLS}
      >
        <option value="0" disabled>
          Seleccionar...
        </option>
        {suppliers.map((supplier) => (
          <option
            key={supplier.id}
            value={supplier.id}
            className="bg-white dark:bg-zinc-900 text-slate-900 dark:text-white"
          >
            {supplier.nombre}
          </option>
        ))}
      </FormSelect>

      {proveedorId > 0 ? (
        // Se remonta al cambiar de proveedor: la lista se relee al abrir.
        <SupplierPayables
          key={proveedorId}
          proveedorId={proveedorId}
          selected={selection.cuentas}
          onSelect={(cuentas) => onChange({ ...selection, cuentas })}
          onContinue={onContinue}
          blockedBy={blockedBy}
        />
      ) : (
        <div className="flex items-center justify-between gap-3 pt-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Elige el proveedor para ver sus cuentas por pagar pendientes.
          </p>
          <Button variant="primary" disabled>
            Continuar
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * CxP Pendiente/Parcial con saldo del proveedor, RELEÍDAS al abrir el paso: el
 * importe de cada línea se siembra con el saldo, así que no se elige con la
 * copia en caché. Si esa relectura falla, se muestra el error.
 */
function SupplierPayables({
  proveedorId,
  selected,
  onSelect,
  onContinue,
  blockedBy,
}: {
  proveedorId: number;
  selected: CuentaPorPagar[];
  onSelect: (cuentas: CuentaPorPagar[]) => void;
  onContinue: (cuentas: CuentaPorPagar[]) => void;
  blockedBy?: string;
}) {
  const { cuentasPorPagar, isLoading, isError, isFetching, isFetchedAfterMount, refetch } =
    useCuentasPorPagar(proveedorId, { refetchOnMount: "always" });

  // Hasta que termina la relectura al abrir no se avanza: se sembraría el saldo
  // de la copia en caché.
  const isRefreshing = !isFetchedAfterMount;
  const selection = deriveDocumentSelection({
    items: cuentasPorPagar,
    selected,
    getKey: (cuenta) => cuenta.id,
    isLoading,
    isError,
    isRefreshing,
  });
  // El candado sale de lo ELEGIDO (la primera), no de la lista.
  const lock = paymentCurrencyLock(selected);
  const lockCodigo = selected[0]?.moneda_codigo ?? null;
  const sucursalLock = sucursalLockFrom(selected[0]);
  const blockReason = (cuenta: CuentaPorPagar) =>
    getPaymentCxpBlockReason(cuenta, lock, lockCodigo, sucursalLock);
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
        ? `La factura ${cxpLabel(selection.gone[0])} ya no tiene saldo por pagar: quítala para continuar.`
        : `Las facturas ${selection.gone.map(cxpLabel).join(", ")} ya no tienen saldo por pagar: quítalas para continuar.`;

  return (
    <>
      <DocumentSelectionList<CuentaPorPagar, number>
        mode="multiple"
        items={cuentasPorPagar}
        isLoading={isLoading}
        isError={isError}
        isRetrying={isFetching}
        onRetry={() => void refetch()}
        loadingTitle="Cargando cuentas por pagar"
        loadingMessage="Obteniendo las facturas pendientes del proveedor..."
        errorTitle="No se pudieron cargar las cuentas por pagar"
        errorMessage="Vuelve a intentarlo para elegir las facturas."
        selected={selected}
        onChange={onSelect}
        getKey={(cuenta) => cuenta.id}
        searchPlaceholder="Buscar por folio de factura..."
        filterPredicate={(cuenta, term) =>
          (cuenta.factura_proveedor_folio ?? "").toLowerCase().includes(term) ||
          String(cuenta.id).includes(term)
        }
        emptyMessage="Este proveedor no tiene cuentas por pagar pendientes."
        noResultsMessage="No se encontraron cuentas por pagar"
        getItemDisabledReason={blockReason}
        renderContent={(cuenta) => <CxpOption cuenta={cuenta} />}
        goneMessage={goneMessage}
      />
      {/* Lo elegido que ya no aparece se quita aquí: su fila ya no está en la lista. */}
      {selection.gone.length > 0 && (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="secondary"
            rounded="full"
            onClick={() => onSelect(selection.current)}
          >
            Quitar las que ya no aparecen
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 pt-2">
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {isRefreshing && !isLoading && !isError
            ? "Actualizando los saldos..."
            : selection.current.length > 0
            ? `${selection.current.length} ${selection.current.length === 1 ? "factura elegida" : "facturas elegidas"}${
                lockCodigo ? ` · ${lockCodigo}` : ""
              }${sucursalLock?.nombre ? ` · ${sucursalLock.nombre}` : ""}`
            : "Elige las facturas que cubre el pago; todas en la misma moneda y sucursal."}
        </p>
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
    </>
  );
}

function CxpOption({ cuenta }: { cuenta: CuentaPorPagar }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
          {cxpLabel(cuenta)}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {/* `timeZone: "UTC"`: `fecha_vencimiento` es una fecha-calendario
              "YYYY-MM-DD"; sin esto un navegador al oeste de Greenwich la
              pinta un día antes. Convención de finanzas (CxC/CxP/pólizas). */}
          {cuenta.estatus} · Vence {formatShortDate(cuenta.fecha_vencimiento, { timeZone: "UTC" })}
          {cuenta.sucursal_nombre ? ` · ${cuenta.sucursal_nombre}` : ""}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[11px] text-slate-400 dark:text-slate-500">Saldo</p>
        <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-white">
          {/* En la moneda de la FACTURA; sin ella, sin símbolo. */}
          {formatMoneyValueOrDash(cuenta.saldo, cuenta.moneda_codigo)}
        </p>
      </div>
    </div>
  );
}
