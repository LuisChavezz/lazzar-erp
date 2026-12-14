"use client";

import type { ReactNode } from "react";
import { SearchInput } from "@/src/components/SearchInput";
import { SelectListRow } from "@/src/components/SelectListRow";
import { LoadingSpinnerIcon } from "@/src/components/Icons";

interface ServerSearchSelectListProps<T> {
  /** Texto del buscador TAL CUAL se teclea; el consumidor lo debounce para su consulta. */
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  /** Coincidencias de la búsqueda en el servidor (una página). */
  results: T[];
  /**
   * OPCIONAL. Coincidencias que NO dependen de la búsqueda en el servidor: un
   * catálogo corto ya cargado en memoria que el consumidor filtra con el mismo
   * término (p. ej. las muestras sin catálogo del alta de OP). Se pintan antes
   * de `results` y siguen visibles y elegibles aunque la búsqueda del servidor
   * esté cargando o haya fallado: "Buscando...", el error con "Reintentar" y el
   * aviso de que hay más solo se refieren a `results`. Sin la prop la lista se
   * comporta exactamente igual que siempre.
   */
  localResults?: T[];
  /**
   * Lo SELECCIONADO, fijo arriba y visible aunque la búsqueda no lo incluya
   * (issue #262): confirmar nunca aplica una selección que el usuario no ve.
   * Lo arma el consumidor con lo que sabe de cada seleccionado (el objeto que
   * eligió, o los datos guardados del registro), nunca buscándolo en
   * `results`. Se omite de los resultados para no repetirlo.
   */
  pinned: T[];
  getKey: (item: T) => string | number;
  isSelected: (item: T) => boolean;
  onSelect: (item: T) => void;
  /** Indicador a la izquierda de cada fila (radio para selección única, casilla para múltiple). */
  renderIndicator: (selected: boolean) => ReactNode;
  /** Contenido de cada fila (a la derecha del indicador). */
  renderContent: (item: T) => ReactNode;
  /** Ya hay resultados que pintar (de esta búsqueda o, mientras llega, de la anterior). */
  hasResults: boolean;
  /** La búsqueda actual nunca cargó y falló. */
  isInitialError: boolean;
  /** Hay una búsqueda en camino: los resultados pintados son de la anterior. */
  isSearching: boolean;
  /**
   * Reintenta la búsqueda que falló. Sin él no se ofrece "Reintentar": un
   * rechazo definitivo (un 403) respondería lo mismo.
   */
  onRetry?: () => void;
  /** Total de coincidencias en el servidor; si supera `results`, se avisa que hay más. */
  total: number;
  /** Sin coincidencias y sin término de búsqueda. */
  emptyMessage: string;
  /** Sin coincidencias para el término tecleado. */
  noResultsMessage: string;
  errorMessage: string;
  /** Alto máximo de la lista con scroll (clase de Tailwind). */
  maxHeightClassName?: string;
  /**
   * OPCIONAL (apagado por defecto). Motivo por el que `item` NO se puede elegir,
   * o `null` si se puede (ver `SelectListRow.disabledReason`). Aplica a los
   * resultados, NUNCA a las filas fijadas: lo ya elegido siempre se puede
   * quitar, aunque su motivo cambie después. Sin la prop todas las filas se
   * pueden elegir, igual que siempre.
   */
  getItemDisabledReason?: (item: T) => string | null;
  /**
   * OPCIONAL (apagado por defecto). Con `true`, una fila FIJADA cuyo
   * `getItemDisabledReason` da motivo lo MUESTRA debajo, pero la fila sigue
   * activa: lo ya elegido que dejó de ser elegible dice por qué y se puede
   * quitar (ver `SelectListRow.noticeReason`). Quien lo use debe impedir
   * además confirmar esa selección (lo hace `ServerSearchPickerDialogContent`).
   * Sin la prop las filas fijadas no muestran motivo, igual que siempre.
   */
  showPinnedReason?: boolean;
}

/**
 * Lista de selección cuya búsqueda corre EN EL SERVIDOR: el consumidor hace la
 * consulta (debounced, con `limit`) y pasa sus coincidencias en `results`.
 * Hermana de `SearchableSelectList`, que filtra en memoria un arreglo
 * precargado: mismo renglón y mismo indicador, pero aquí lo seleccionado se
 * recibe aparte (`pinned`), porque puede no estar en la página de resultados.
 *
 * Los estados de carga y error solo ocupan la zona de resultados: lo
 * seleccionado y el buscador siguen montados.
 */
export function ServerSearchSelectList<T>({
  search,
  onSearchChange,
  searchPlaceholder,
  results,
  localResults = [],
  pinned,
  getKey,
  isSelected,
  onSelect,
  renderIndicator,
  renderContent,
  hasResults,
  isInitialError,
  isSearching,
  onRetry,
  total,
  emptyMessage,
  noResultsMessage,
  errorMessage,
  maxHeightClassName = "max-h-60",
  getItemDisabledReason,
  showPinnedReason = false,
}: ServerSearchSelectListProps<T>) {
  const pinnedKeys = new Set(pinned.map(getKey));
  const rest = results.filter((item) => !pinnedKeys.has(getKey(item)));
  const localRest = localResults.filter((item) => !pinnedKeys.has(getKey(item)));
  const hasSearch = search.trim() !== "";
  // El servidor tiene más coincidencias de las que trajo la página. El aviso
  // cuenta las filas listadas bajo "Resultados" (`rest`, sin las fijadas
  // arriba), no `results`, para no contradecir lo que se ve.
  const hasMore = total > results.length;

  // Una fila fijada (lo seleccionado) nunca se deshabilita: siempre se puede
  // quitar de la selección. Con `showPinnedReason` dice por qué ya no se podría
  // elegir, sin dejar de responder.
  const renderRow = (item: T, { isPinned = false }: { isPinned?: boolean } = {}) => {
    const selected = isSelected(item);
    const reason = getItemDisabledReason?.(item) ?? null;
    return (
      <SelectListRow
        key={getKey(item)}
        selected={selected}
        onSelect={() => onSelect(item)}
        indicator={renderIndicator(selected)}
        disabledReason={isPinned ? null : reason}
        noticeReason={isPinned && showPinnedReason ? reason : null}
      >
        {renderContent(item)}
      </SelectListRow>
    );
  };

  return (
    <div
      className="flex flex-col gap-3"
      // Enter en el buscador NO envía el formulario que envuelva la lista: se
      // escribe ahí para buscar.
      onKeyDown={(event) => {
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
        }
      }}
    >
      <SearchInput value={search} onChange={onSearchChange} placeholder={searchPlaceholder} />

      <div className={`${maxHeightClassName} overflow-y-auto space-y-1 pr-1`}>
        {pinned.map((item) => renderRow(item, { isPinned: true }))}

        {pinned.length > 0 && (
          <div className="pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Resultados de la búsqueda
          </div>
        )}

        {localRest.map((item) => renderRow(item))}

        {isInitialError ? (
          <p role="alert" className="py-4 text-center text-sm text-red-500">
            {errorMessage}
            {onRetry && (
              <>
                {" "}
                <button
                  type="button"
                  onClick={onRetry}
                  className="font-semibold underline cursor-pointer"
                >
                  Reintentar
                </button>
              </>
            )}
          </p>
        ) : !hasResults ? (
          <p
            role="status"
            className="flex items-center justify-center gap-2 py-6 text-sm text-slate-400"
          >
            <LoadingSpinnerIcon className="w-4 h-4 animate-spin" aria-hidden="true" />
            Buscando...
          </p>
        ) : rest.length === 0 && !hasMore ? (
          // Vacío solo si de verdad no hay coincidencias: si la página traía
          // únicamente lo ya fijado arriba, eso ES una coincidencia y no se dice
          // "No se encontraron…"; si el servidor tiene más, abajo va el aviso de
          // que hay más. Con coincidencias locales pintadas arriba, tampoco.
          localRest.length === 0 &&
          results.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-400">
              {hasSearch ? noResultsMessage : emptyMessage}
            </p>
          )
        ) : (
          <div
            aria-busy={isSearching || undefined}
            className={`space-y-1 transition-opacity ${isSearching ? "opacity-60" : ""}`}
          >
            {rest.map((item) => renderRow(item))}
            {hasMore && (
              <p className="pt-2 text-center text-xs text-slate-400 dark:text-slate-500">
                {rest.length === 0
                  ? `Hay ${total} coincidencias, pero las de esta página ya están seleccionadas arriba.`
                  : `Hay ${total} coincidencias y aquí se listan solo ${rest.length}.`}{" "}
                Escribe más para acotar la búsqueda.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
