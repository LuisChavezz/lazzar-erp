"use client";

import { ServerSearchSelectList } from "@/src/components/ServerSearchSelectList";
import { renderRadioIndicator } from "@/src/components/RadioIndicator";
import { selectorForbiddenMessage } from "@/src/utils/selectorForbiddenMessage";
import { usePackingSearchField } from "../hooks/usePackingSelector";
import type { ShipmentOnboardingPacking } from "../interfaces/shipping-onboarding.interface";
import { packingAlmacenActual } from "../utils/packingAlmacen";

interface ShippingPackingSelectorProps {
  selectedPackingId: number | null;
  onSelect: (packingId: number) => void;
  /** Bloquea la selección mientras el registro está en vuelo. */
  disabled?: boolean;
}

/**
 * Selector del packing a despachar. Busca EN EL SERVIDOR
 * (`wms/packings/selector/`, EC-987): los mismos candidatos del onboarding de
 * despacho, sin su tope de 50, por folio, pedido, cliente, almacén o folio del
 * surtido. Mismo patrón que `PackingWizardStep1`.
 *
 * Solo se muestra sin embarque elegido (al elegir, el formulario lo reemplaza
 * por el resumen con "Cambiar"), así que no hay selección que fijar arriba.
 * Un embarque que el backend rechaza al cargarlo sale de las búsquedas en
 * caché (`dropRejectedPacking`) antes de volver aquí.
 */
export function ShippingPackingSelector({
  selectedPackingId,
  onSelect,
  disabled = false,
}: ShippingPackingSelectorProps) {
  const packingSearch = usePackingSearchField();
  const forbidden = selectorForbiddenMessage(packingSearch.error);

  return (
    // `fieldset disabled` (no `pointer-events-none`): además del mouse hay que
    // sacar del tab order el buscador y los botones de cada packing. Con solo
    // `pointer-events-none` se puede tabular y pulsar Enter durante el POST,
    // cambiando de packing con el registro anterior en vuelo — el error de
    // datos obsoletos que llegara después refetchearía y se explicaría sobre
    // líneas que ya no están en pantalla. Mismo tratamiento que la tabla de
    // líneas en `ShippingCreateForm`.
    <fieldset disabled={disabled} className={`space-y-3 ${disabled ? "opacity-60" : ""}`}>
      <ServerSearchSelectList<ShipmentOnboardingPacking>
        search={packingSearch.search}
        onSearchChange={packingSearch.setSearch}
        searchPlaceholder="Buscar embarque por folio, pedido, cliente o almacén..."
        results={packingSearch.items}
        pinned={[]}
        total={packingSearch.total}
        hasResults={packingSearch.hasResults}
        isInitialError={packingSearch.isInitialError}
        isSearching={packingSearch.isSearching}
        // Un 403 (sin el código de alta) trae su `detail` y no se reintenta.
        onRetry={forbidden ? undefined : () => void packingSearch.refetch()}
        getKey={(packing) => packing.id}
        isSelected={(packing) => packing.id === selectedPackingId}
        // Selección única SIN alternancia: a diferencia del Paso 1 de packing,
        // aquí deseleccionar no lleva a ningún lado (no hay botón "Continuar"
        // que deshabilitar) y solo vaciaría la tabla de líneas ya cargada.
        onSelect={(packing) => onSelect(packing.id)}
        emptyMessage="No hay embarques disponibles para enviar."
        noResultsMessage="No se encontraron embarques"
        errorMessage={forbidden ?? "No se pudieron cargar los embarques."}
        maxHeightClassName="max-h-80"
        renderIndicator={renderRadioIndicator}
        renderContent={(packing) => (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                {packing.folio}
              </p>
              {packing.pedido_folio && (
                <span className="text-xs font-mono text-slate-400 dark:text-slate-500 truncate">
                  {packing.pedido_folio}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {/* Almacén donde están hoy las prendas (ver `packingAlmacenActual`). */}
              {packing.cliente_nombre ?? "—"} · {packingAlmacenActual(packing)}
            </p>
          </>
        )}
      />
    </fieldset>
  );
}
