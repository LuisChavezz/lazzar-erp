"use client";

import { renderCheckboxIndicator } from "@/src/components/CheckboxIndicator";
import { SectionTitle } from "@/src/components/DetailDialogPrimitives";
import { SearchableSelectList } from "@/src/components/SearchableSelectList";
import { StatusBadge } from "@/src/components/StatusBadge";
import { MAX_CANTIDAD_UI } from "../constants/rfidLabelLimits";
import { RFID_TAG_STATUS_CONFIG, RFID_TAG_UNCONFIRMED_CONFIG } from "../constants/rfidLabelStatus";
import type { RfidLabelReprint } from "../hooks/useRfidLabelReprint";
import { matchesEpcSearch, printedEpc } from "../utils/rebuildLabelZpl";

/** Filas que se pintan a la vez, además de las elegidas: una impresión puede
 *  traer miles de etiquetas. El resto sale al buscar. */
const MAX_VISIBLE_LABELS = 50;

/**
 * Etiquetas de una impresión RFID, para elegir cuáles reimprimir o copiar. Cada
 * una se muestra con su EPC como lo trae impreso la etiqueta física, que es lo
 * único que la identifica en la mano: el número de etiqueta no va impreso.
 */
export function RfidLabelSelector({ reprint }: { reprint: RfidLabelReprint }) {
  const { labels, selectedIds, isAtLimit, toggle, progress, unconfirmed } = reprint;
  const count = selectedIds.size;
  const unconfirmedIds = new Set(unconfirmed.map((label) => label.etiqueta.id));

  return (
    <div>
      <SectionTitle>Etiquetas a reimprimir</SectionTitle>
      <p className="mb-2 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
        {count === 0
          ? "Ninguna seleccionada"
          : `${count} de ${labels.length} ${count === 1 ? "seleccionada" : "seleccionadas"}`}
        {isAtLimit &&
          `. Llegaste al máximo de ${MAX_CANTIDAD_UI} etiquetas por envío: quita alguna para elegir otra.`}
      </p>
      {/* `inert` durante el envío: cambiar la selección no cambiaría lo que ya
          va en camino. */}
      <div
        inert={progress !== null}
        aria-busy={progress !== null}
        className={progress !== null ? "opacity-60" : undefined}
      >
        <SearchableSelectList
          items={labels}
          searchPlaceholder="Buscar EPC o sus últimos 8"
          filterPredicate={(label, term) => matchesEpcSearch(label.etiqueta.epc, term)}
          getKey={(label) => label.etiqueta.id}
          isSelected={(label) => selectedIds.has(label.etiqueta.id)}
          onSelect={toggle}
          renderIndicator={renderCheckboxIndicator}
          getItemDisabledReason={(label) => {
            if (label.etiqueta.estado === "CANCELADO") return "Cancelada: no se puede reimprimir.";
            if (isAtLimit && !selectedIds.has(label.etiqueta.id)) return "Máximo de etiquetas alcanzado.";
            return null;
          }}
          renderContent={(label) => (
            <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="min-w-0">
                <span className="block text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {/* Si no cabe, baja completo el final: es lo que se compara. */}
                  EPC: {printedEpc(label.etiqueta.epc).slice(0, -8)}
                  <wbr />
                  {label.etiqueta.epc.slice(-8)}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Etiqueta {label.numero} de {labels.length}
                </span>
              </span>
              <span className="flex flex-wrap items-center gap-1.5">
                {unconfirmedIds.has(label.etiqueta.id) && (
                  <StatusBadge status="SIN_CONFIRMAR" config={RFID_TAG_UNCONFIRMED_CONFIG} />
                )}
                <StatusBadge status={label.etiqueta.estado} config={RFID_TAG_STATUS_CONFIG} />
              </span>
            </span>
          )}
          emptyMessage="Esta impresión no tiene etiquetas."
          noResultsMessage="Ninguna etiqueta coincide con ese EPC."
          pinSelected
          maxVisible={MAX_VISIBLE_LABELS}
        />
      </div>
    </div>
  );
}
