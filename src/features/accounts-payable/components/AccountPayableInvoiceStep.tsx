"use client";

import { Button } from "@/src/components/Button";
import { DocumentSelectionList } from "@/src/components/DocumentSelectionList";
import { FormSelect } from "@/src/components/FormSelect";
import { Loader } from "@/src/components/Loader";
import { InfoIcon } from "@/src/components/Icons";
import { COMPACT_FIELD_CLS } from "@/src/constants/formStyles";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import { formatShortDate } from "@/src/utils/formatDate";
import { deriveDocumentSelection, readFailedAfterMount } from "@/src/utils/documentSelection";
import { useSuppliers } from "@/src/features/suppliers/hooks/useSuppliers";
import { ocFolioLabel } from "@/src/features/supplier-invoices/utils/supplierInvoiceLabels";
import { useFacturasProveedor } from "../hooks/useFacturasProveedor";
import type { FacturaProveedorBase } from "../interfaces/factura-proveedor.interface";

/** Lo que el Paso 1 decidió: el proveedor y la factura elegida (copia vista). */
export interface AccountPayableInvoiceSelection {
  proveedor: number;
  factura: FacturaProveedorBase | null;
}

interface AccountPayableInvoiceStepProps {
  selection: AccountPayableInvoiceSelection;
  onChange: (selection: AccountPayableInvoiceSelection) => void;
  /** Avanza con la fila VIGENTE de la factura elegida. */
  onContinue: (factura: FacturaProveedorBase) => void;
}

/**
 * Lista vacía: el servidor ya excluye las que tienen CxP, así que no se
 * distingue "no tiene registradas" de "todas tienen cuenta por pagar".
 */
export const FACTURAS_SIN_CXP_EMPTY_MESSAGE =
  "Este proveedor no tiene facturas registradas sin cuenta por pagar.";

const facturaLabel = (factura: Pick<FacturaProveedorBase, "id" | "folio">) =>
  factura.folio || `Factura #${factura.id}`;

/**
 * Paso 1 ("Factura") del alta manual de CxP: el proveedor y una de sus facturas
 * `Registrada` que no tenga cuenta por pagar. Cambiar de proveedor descarta la
 * factura elegida.
 */
export function AccountPayableInvoiceStep({
  selection,
  onChange,
  onContinue,
}: AccountPayableInvoiceStepProps) {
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
              Para registrar una cuenta por pagar primero se necesitan proveedores registrados.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <FormSelect
        label="Proveedor"
        name="proveedor"
        value={String(selection.proveedor)}
        onChange={(event) => {
          const proveedor = Number(event.target.value);
          if (proveedor !== selection.proveedor) onChange({ proveedor, factura: null });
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

      {selection.proveedor > 0 ? (
        // Se remonta al cambiar de proveedor: cada lista se relee al abrir.
        <SupplierInvoices
          key={selection.proveedor}
          proveedor={selection.proveedor}
          selected={selection.factura}
          onSelect={(factura) => onChange({ ...selection, factura })}
          onContinue={onContinue}
        />
      ) : (
        <div className="flex items-center justify-between gap-3 pt-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Elige el proveedor para ver sus facturas registradas sin cuenta por pagar.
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
 * Facturas `Registrada` del proveedor sin CxP, ya cruzadas por el servidor
 * (`sin_cxp=true`, ver `useFacturasProveedor`). La lectura se repite al abrir
 * el paso: una CxP generada en otra pantalla saca a su factura de la lista. Si
 * esa relectura falla, se muestra el error en vez de la copia en caché.
 */
function SupplierInvoices({
  proveedor,
  selected,
  onSelect,
  onContinue,
}: {
  proveedor: number;
  selected: FacturaProveedorBase | null;
  onSelect: (factura: FacturaProveedorBase | null) => void;
  onContinue: (factura: FacturaProveedorBase) => void;
}) {
  const facturas = useFacturasProveedor(proveedor, { refetchOnMount: "always" });

  const isLoading = facturas.isLoading;
  const isError = facturas.isInitialError || readFailedAfterMount(facturas);
  const disponibles = facturas.facturasProveedor;

  // Hasta que termina la relectura al abrir no se avanza: la copia en caché
  // puede ofrecer una factura que ya tiene CxP.
  const isRefreshing = !facturas.isFetchedAfterMount;
  const selection = deriveDocumentSelection({
    items: disponibles,
    selected: selected ? [selected] : [],
    getKey: (factura) => factura.id,
    isLoading,
    isError,
    isRefreshing,
  });
  const current = selection.current[0] ?? null;
  const gone = selection.gone[0] ?? null;

  return (
    <>
      <DocumentSelectionList<FacturaProveedorBase, number>
        mode="single"
        items={disponibles}
        isLoading={isLoading}
        isError={isError}
        isRetrying={facturas.isFetching}
        onRetry={() => void facturas.refetch()}
        loadingTitle="Cargando facturas"
        loadingMessage="Obteniendo las facturas registradas del proveedor..."
        errorTitle="No se pudieron cargar las facturas del proveedor"
        errorMessage="Vuelve a intentarlo para elegir la factura."
        selected={selected ? [selected] : []}
        onChange={(next) => onSelect(next[0] ?? null)}
        getKey={(factura) => factura.id}
        searchPlaceholder="Buscar por folio de factura, OC o recepción..."
        filterPredicate={(factura, term) =>
          (factura.folio ?? "").toLowerCase().includes(term) ||
          String(factura.id).includes(term) ||
          ocFolioLabel(factura).toLowerCase().includes(term) ||
          (factura.recepcion_folio ?? "").toLowerCase().includes(term)
        }
        emptyMessage={FACTURAS_SIN_CXP_EMPTY_MESSAGE}
        noResultsMessage="No se encontraron facturas"
        renderContent={(factura) => <FacturaOption factura={factura} />}
        goneMessage={
          gone
            ? `La factura ${facturaLabel(gone)} ya no está disponible (ya tiene cuenta por pagar o dejó de estar registrada): elige otra.`
            : null
        }
      />

      <div className="flex items-center justify-between gap-3 pt-2">
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {isRefreshing && !isLoading && !isError
            ? "Actualizando las facturas..."
            : current
            ? `Factura elegida: ${facturaLabel(current)}`
            : "Solo facturas registradas que aún no tienen cuenta por pagar."}
        </p>
        <Button
          variant="primary"
          disabled={current === null}
          onClick={() => {
            if (current) onContinue(current);
          }}
        >
          Continuar
        </Button>
      </div>
    </>
  );
}

function FacturaOption({ factura }: { factura: FacturaProveedorBase }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
          {facturaLabel(factura)}
        </p>
        {/* Contexto de origen (EC-466): folios de la OC y la recepción. */}
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate font-mono">
          {[ocFolioLabel(factura), factura.recepcion_folio ?? ""].filter(Boolean).join(" · ")}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {/* `timeZone: "UTC"`: fechas-calendario "YYYY-MM-DD". */}
          Emitida {formatShortDate(factura.fecha_emision, { timeZone: "UTC" })} · Vence{" "}
          {formatShortDate(factura.fecha_vencimiento, { timeZone: "UTC" })}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="text-[11px] text-slate-400 dark:text-slate-500">Total</p>
        <p className="text-sm font-bold tabular-nums text-slate-800 dark:text-white">
          {formatMoneyValueOrDash(factura.total, factura.moneda_codigo)}
        </p>
      </div>
    </div>
  );
}
