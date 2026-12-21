"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SearchInput } from "@/src/components/SearchInput";
import { SelectListRow } from "@/src/components/SelectListRow";
import { resolveSelectRows } from "@/src/components/searchableSelectRows";
import { useDebounce } from "@/src/hooks/useDebounce";

interface SearchableSelectListProps<T> {
  items: T[];
  /** Altura del área de la lista (por defecto `max-h-60`). */
  listClassName?: string;
  searchPlaceholder: string;
  /** Determina si `item` coincide con el término de búsqueda (ya en minúsculas y sin espacios extremos). */
  filterPredicate: (item: T, term: string) => boolean;
  getKey: (item: T) => string | number;
  isSelected: (item: T) => boolean;
  onSelect: (item: T) => void;
  /** Indicador a la izquierda de cada fila (radio para selección única, casilla para múltiple). */
  renderIndicator: (selected: boolean) => ReactNode;
  /** Contenido de cada fila (a la derecha del indicador). */
  renderContent: (item: T) => ReactNode;
  /** Mensaje cuando `items` está vacío. */
  emptyMessage: string;
  /**
   * Mensaje cuando la búsqueda no encuentra resultados. Si hay algo elegido
   * fijo arriba, va debajo.
   */
  noResultsMessage: string;
  /**
   * OPCIONAL (apagado por defecto). Motivo por el que `item` NO se puede elegir,
   * o `null` si se puede. Con motivo, la fila queda deshabilitada (no dispara
   * `onSelect`) y el motivo se muestra bajo su contenido. Se marca con
   * `aria-disabled`, no con `disabled`: sigue en el orden de tabulación para que
   * el teclado y el lector de pantalla lleguen a ella y a su motivo, y el clic,
   * Enter y Espacio no hacen nada. Sin la prop todas las filas se pueden
   * elegir, igual que siempre.
   */
  getItemDisabledReason?: (item: T) => string | null;
  /**
   * OPCIONAL. Milisegundos que espera el filtrado tras la última tecla, para
   * catálogos grandes (miles de ítems). Sin la prop filtra en cada tecla.
   */
  debounceMs?: number;
  /**
   * OPCIONAL. Máximo de filas SIN elegir que se pintan de entrada; el resto se
   * ofrece buscando. Lo elegido no cuenta para el tope y siempre se pinta: al
   * elegir una fila se agrega otra al final. Sin la prop se pintan todas.
   */
  maxVisible?: number;
}

/**
 * Lista buscable de selección con un renglón por ítem (radio o casilla según
 * `renderIndicator`). Extraída de `InvoiceOrderSelector` y del antiguo alta
 * manual de OP, que compartían esta estructura pero diferían en el modo de
 * selección (única vs múltiple) y en los campos mostrados por fila —
 * de ahí que ambos aspectos queden parametrizados en vez de fijos aquí.
 *
 * Lo elegido SIEMPRE se pinta, aunque la búsqueda lo excluya: confirmar nunca
 * aplica una selección que no está en la lista (issue #262). Se fija arriba al
 * abrir la lista y cada vez que cambia la búsqueda, NUNCA al hacer clic: si la
 * fila subiera en ese momento, otra quedaría bajo el cursor y un doble clic
 * elegiría la equivocada (EC-1157). Por lo mismo, una fila fijada que se
 * deselecciona se queda en su lugar hasta que cambie la búsqueda. El orden lo
 * resuelve `resolveSelectRows`.
 */
export function SearchableSelectList<T>({
  items,
  listClassName,
  searchPlaceholder,
  filterPredicate,
  getKey,
  isSelected,
  onSelect,
  renderIndicator,
  renderContent,
  emptyMessage,
  noResultsMessage,
  getItemDisabledReason,
  debounceMs = 0,
  maxVisible,
}: SearchableSelectListProps<T>) {
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, debounceMs);
  const effectiveSearch = debounceMs > 0 ? debouncedSearch : search;

  const term = effectiveSearch.toLowerCase().trim();
  const hasItems = items.length > 0;

  // Lo elegido al abrir o al cambiar la búsqueda. Se vuelve a tomar también
  // cuando los ítems llegan con la lista ya montada (carga tardía o un refresco
  // que la vació): para el usuario, es ahí cuando la lista se abre.
  const takePins = () => ({
    term,
    hasItems,
    pinnedKeys: new Set(items.filter(isSelected).map(getKey)),
    tailKeys: [] as (string | number)[],
  });
  const [storedPins, setPins] = useState(takePins);
  const isStale = storedPins.term !== term || storedPins.hasItems !== hasItems;
  const pins = isStale ? takePins() : storedPins;

  const matches = term ? items.filter((item) => filterPredicate(item, term)) : items;
  const { rows, addedKeys, hiddenCount } = resolveSelectRows({
    items,
    matches,
    pinnedKeys: pins.pinnedKeys,
    tailKeys: pins.tailKeys,
    getKey,
    isSelected,
    maxVisible,
  });
  // Ajuste durante el render, no en un efecto: no se pinta un orden intermedio.
  if (isStale || addedKeys.length > 0) {
    setPins({ ...pins, tailKeys: [...pins.tailKeys, ...addedKeys] });
  }

  // Una búsqueda nueva empieza arriba, donde queda fijo lo elegido.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [term]);

  return (
    <div className="flex flex-col gap-3">
      <SearchInput value={search} onChange={setSearch} placeholder={searchPlaceholder} />

      <div ref={listRef} className={`${listClassName ?? "max-h-60"} overflow-y-auto space-y-1 pr-1`}>
        {!hasItems ? (
          <p className="text-sm text-slate-400 text-center py-6">{emptyMessage}</p>
        ) : (
          rows.map((item) => {
            const selected = isSelected(item);
            return (
              <SelectListRow
                key={getKey(item)}
                selected={selected}
                onSelect={() => onSelect(item)}
                indicator={renderIndicator(selected)}
                disabledReason={getItemDisabledReason?.(item) ?? null}
              >
                {renderContent(item)}
              </SelectListRow>
            );
          })
        )}
        {hasItems && matches.length === 0 && (
          <p className="text-sm text-slate-400 text-center py-6">{noResultsMessage}</p>
        )}
        {hiddenCount > 0 && (
          <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-2">
            Mostrando {rows.length} de {rows.length + hiddenCount}. Escribe para encontrar el resto.
          </p>
        )}
      </div>
    </div>
  );
}
