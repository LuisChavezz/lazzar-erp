"use client";

import { useState } from "react";
import { FormSubmitButton } from "@/src/components/FormButtons";
import { ServerSearchSelectList } from "@/src/components/ServerSearchSelectList";
import { renderRadioIndicator } from "@/src/components/RadioIndicator";
import { selectorForbiddenMessage } from "@/src/utils/selectorForbiddenMessage";
import { usePickingSearchField, usePickingsByIds } from "../hooks/usePickingSelector";
import type { PackingOnboardingPicking } from "../interfaces/packing-onboarding.interface";

interface PackingWizardStep1Props {
  /** El surtido ya elegido (al "Regresar" del Paso 2), o `null`. */
  initialSelected: PackingOnboardingPicking | null;
  onNext: (picking: PackingOnboardingPicking) => void;
  /**
   * Id del aviso que impide avanzar (un embarque anterior quedó sin respuesta,
   * EC-1082): el botón se deshabilita y lo nombra.
   */
  blockedBy?: string;
}

/**
 * Paso 1 del asistente de packing: elegir el picking origen, nada más —
 * operador/almacén/empresa/sucursal/pedido se heredan de él en el backend
 * (ver `packing.schema.ts`).
 *
 * Busca EN EL SERVIDOR (`wms/pickings/selector/`, EC-987): los mismos candidatos
 * del onboarding, sin su tope de 50, por folio, pedido, cliente o almacén. El
 * surtido elegido se guarda como objeto y sigue fijo arriba aunque la búsqueda
 * no lo traiga (`ServerSearchSelectList`, mismo patrón que `BomStep1`).
 *
 * Al volver del Paso 2 el elegido viene de antes: se confirma por `?ids=` que
 * siga siendo candidato. Si el selector ya no lo devuelve (se empacó, trasladó
 * o canceló, o se retuvo su pedido), se marca como no disponible y no se deja
 * avanzar con él.
 */
export function PackingWizardStep1({ initialSelected, onNext, blockedBy }: PackingWizardStep1Props) {
  const pickingSearch = usePickingSearchField();
  const forbidden = selectorForbiddenMessage(pickingSearch.error);
  const [selected, setSelected] = useState<PackingOnboardingPicking | null>(initialSelected);

  // Solo el que viene de antes necesita confirmación: uno recién elegido salió
  // de una búsqueda de esta misma apertura.
  const verifyId = selected !== null && selected.id === initialSelected?.id ? selected.id : null;
  const verification = usePickingsByIds(verifyId !== null ? [verifyId] : []);
  // La confirmación se relee en cada vuelta (`WMS_SELECTOR_FRESHNESS.byIds`):
  // mientras va en camino no se decide con la respuesta anterior ni se avanza.
  const isVerifying = verifyId !== null && verification.isFetching;
  const isSelectedUnavailable =
    verifyId !== null &&
    !isVerifying &&
    verification.isResolved &&
    !verification.itemsById.has(verifyId);

  const canAdvance = selected !== null && !isSelectedUnavailable && !isVerifying;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (selected !== null && canAdvance && !blockedBy) onNext(selected);
      }}
      className="w-full space-y-5"
    >
      {isSelectedUnavailable && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-900/20 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
        >
          El surtido {selected?.folio} ya no está disponible para empacar: cambió desde que
          lo elegiste. Elige otro de la lista.
        </p>
      )}

      <ServerSearchSelectList<PackingOnboardingPicking>
        search={pickingSearch.search}
        onSearchChange={pickingSearch.setSearch}
        searchPlaceholder="Buscar surtido por folio, pedido, cliente o almacén..."
        results={pickingSearch.items}
        pinned={selected ? [selected] : []}
        total={pickingSearch.total}
        hasResults={pickingSearch.hasResults}
        isInitialError={pickingSearch.isInitialError}
        isSearching={pickingSearch.isSearching}
        // Un 403 (sin el código de alta) trae su `detail` y no se reintenta.
        onRetry={forbidden ? undefined : () => void pickingSearch.refetch()}
        getKey={(picking) => picking.id}
        isSelected={(picking) => picking.id === selected?.id}
        onSelect={(picking) => setSelected((prev) => (prev?.id === picking.id ? null : picking))}
        emptyMessage="No hay surtidos en EMBARQUE para empacar. Para empacar un surtido, trasládalo a EMBARQUE desde su detalle."
        noResultsMessage="No se encontraron surtidos"
        errorMessage={forbidden ?? "No se pudieron cargar los surtidos."}
        maxHeightClassName="max-h-80"
        renderIndicator={renderRadioIndicator}
        renderContent={(picking) => (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                {picking.folio}
              </p>
              {picking.pedido_folio && (
                <span className="text-xs font-mono text-slate-400 dark:text-slate-500 truncate">
                  {picking.pedido_folio}
                </span>
              )}
              {isSelectedUnavailable && picking.id === verifyId && (
                <span className="rounded-full bg-amber-100 dark:bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                  Ya no disponible
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {picking.cliente_nombre ?? "—"} · {picking.almacen_actual_nombre ?? "—"}
            </p>
          </>
        )}
      />

      <div className="flex items-center justify-end gap-3 pt-1">
        <FormSubmitButton
          isPending={false}
          disabled={!canAdvance || Boolean(blockedBy)}
          aria-describedby={blockedBy}
        >
          Continuar a empacar
        </FormSubmitButton>
      </div>
    </form>
  );
}
