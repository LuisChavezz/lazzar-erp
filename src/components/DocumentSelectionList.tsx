"use client";

import type { ReactNode } from "react";
import { Loader } from "@/src/components/Loader";
import { SearchableSelectList } from "@/src/components/SearchableSelectList";
import { renderRadioIndicator } from "@/src/components/RadioIndicator";
import { renderCheckboxIndicator } from "@/src/components/CheckboxIndicator";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import { toggleDocumentSelection } from "@/src/utils/documentSelection";

interface DocumentSelectionListProps<T, K extends string | number> {
  /** `single`: radio, pulsar la elegida la quita. `multiple`: casillas. */
  mode: "single" | "multiple";
  /** La lista VIGENTE: el paso la relee al abrir (`refetchOnMount: "always"`). */
  items: T[];
  isLoading: boolean;
  /**
   * La lista no cargó o su relectura al abrir falló (`readFailedAfterMount`):
   * se muestra el error en vez de la copia en caché, para no elegir con datos
   * viejos.
   */
  isError: boolean;
  isRetrying: boolean;
  onRetry: () => void;
  loadingTitle: string;
  loadingMessage: string;
  errorTitle: string;
  errorMessage: string;
  /**
   * Lo elegido, como la copia que vio el usuario. Se pinta fijo arriba de la
   * lista aunque la búsqueda lo excluya (`pinSelected`); para decidir y avanzar
   * el paso lo vuelve a buscar en la lista vigente (`deriveDocumentSelection`).
   */
  selected: readonly T[];
  onChange: (next: T[]) => void;
  getKey: (item: T) => K;
  searchPlaceholder: string;
  filterPredicate: (item: T, term: string) => boolean;
  emptyMessage: string;
  noResultsMessage: string;
  renderContent: (item: T) => ReactNode;
  /** Motivo por el que un elemento no se puede elegir (fila deshabilitada). */
  getItemDisabledReason?: (item: T) => string | null;
  /**
   * Aviso de que algo elegido ya no aparece en la lista vigente (lo arma el
   * paso con el folio). Con él, el paso no deja avanzar.
   */
  goneMessage?: string | null;
  listClassName?: string;
}

/**
 * Lista del Paso 1 ("elige el documento") de los asistentes de alta: carga,
 * error con "Reintentar", lista buscable con la selección fija arriba (única o
 * múltiple) y el aviso de lo elegido que ya no aparece. La consulta, qué se
 * puede elegir y cuándo se avanza los decide cada paso; las reglas puras viven
 * en `src/utils/documentSelection.ts`.
 */
export function DocumentSelectionList<T, K extends string | number>({
  mode,
  items,
  isLoading,
  isError,
  isRetrying,
  onRetry,
  loadingTitle,
  loadingMessage,
  errorTitle,
  errorMessage,
  selected,
  onChange,
  getKey,
  searchPlaceholder,
  filterPredicate,
  emptyMessage,
  noResultsMessage,
  renderContent,
  getItemDisabledReason,
  goneMessage,
  listClassName,
}: DocumentSelectionListProps<T, K>) {
  const selectedKeys = new Set<K>(selected.map(getKey));

  return (
    <>
      {isLoading ? (
        <Loader title={loadingTitle} message={loadingMessage} />
      ) : isError ? (
        <SectionErrorNotice
          title={errorTitle}
          message={errorMessage}
          onRetry={onRetry}
          isRetrying={isRetrying}
        />
      ) : (
        <SearchableSelectList<T>
          items={items}
          listClassName={listClassName}
          searchPlaceholder={searchPlaceholder}
          filterPredicate={filterPredicate}
          getKey={getKey}
          isSelected={(item) => selectedKeys.has(getKey(item))}
          onSelect={(item) => onChange(toggleDocumentSelection(mode, selected, item, getKey))}
          emptyMessage={emptyMessage}
          noResultsMessage={noResultsMessage}
          renderIndicator={mode === "single" ? renderRadioIndicator : renderCheckboxIndicator}
          pinSelected
          getItemDisabledReason={getItemDisabledReason}
          renderContent={renderContent}
        />
      )}

      {goneMessage && (
        <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
          {goneMessage}
        </p>
      )}
    </>
  );
}
