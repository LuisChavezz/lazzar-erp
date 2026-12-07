/**
 * StepSelectProduct.tsx
 * Componente presentacional para el paso de selección de productos.
 * - Busca en el SERVIDOR (EC-1045): el texto viaja debounced y regresan hasta
 *   50 productos (`QUOTE_PRODUCT_SEARCH_LIMIT`). Si hubo más, se pide afinar.
 * - Lo elegido queda FIJO arriba aunque la búsqueda actual ya no lo incluya,
 *   como `PurchaseOrderVariantLinesPicker`: "Continuar" nunca aplica a una
 *   selección que no se ve.
 * - Expone la cuenta de seleccionados y toggles para servicios adicionales
 *   (bordado y reflejante).
 */
import { memo } from "react";
import { FormInput } from "@/src/components/FormInput";
import { LoadingSpinnerIcon, RejectIcon } from "@/src/components/Icons";
import { plural } from "@/src/utils/plural";
import { QUOTE_PRODUCT_SEARCH_LIMIT } from "../services/actions";
import { AddProductsSelectableItem } from "./AddProductsSelectableItem";
import { SleevecutCheckbox } from "./SleevecutCheckbox";
import type { CatalogRow } from "../types";

interface StepSelectProductProps {
  search: string;
  onSearchChange: (value: string) => void;
  /** Elegidos: fijos arriba aunque la búsqueda actual no los incluya. */
  pinnedRows: CatalogRow[];
  /** Resultados de la búsqueda sin los elegidos. */
  resultRows: CatalogRow[];
  /** Texto ya debounced con el que se buscó (vacío = los primeros por nombre). */
  searchTerm: string;
  /** Hay una búsqueda en camino: los resultados mostrados son de la anterior. */
  isSearching: boolean;
  hasLoadedSearch: boolean;
  isSearchError: boolean;
  /** Rechazo 4xx de la búsqueda: se muestra su texto sin "Reintentar". */
  searchRejection?: string;
  /** El tope dejó productos fuera: se pide afinar la búsqueda. */
  isSearchTruncated: boolean;
  onRetrySearch: () => void;
  selectedRowIds: Set<number>;
  onToggleRow: (row: CatalogRow) => void;
  hasEmbroidery: boolean;
  onToggleEmbroidery: (value: boolean) => void;
  hasReflective: boolean;
  onToggleReflective: (value: boolean) => void;
  hasSleevecut: boolean;
  onToggleSleevecut: (value: boolean) => void;
  /** La selección admite corte de manga (matriz prenda/proceso, CO-04). */
  sleevecutAllowed: boolean;
  sleevecutNotAllowedMessage: string;
  onClearSelection: () => void;
  /**
   * Código ISO de la moneda elegida en la cotización: los precios de los pasos
   * se muestran en ella (EC-606). `null` sin moneda elegida: sin símbolo.
   */
  monedaCodigo: string | null;
}

export const StepSelectProduct = memo(function StepSelectProduct({
  search,
  onSearchChange,
  pinnedRows,
  resultRows,
  searchTerm,
  isSearching,
  hasLoadedSearch,
  isSearchError,
  searchRejection,
  isSearchTruncated,
  onRetrySearch,
  selectedRowIds,
  onToggleRow,
  hasEmbroidery,
  onToggleEmbroidery,
  hasReflective,
  onToggleReflective,
  hasSleevecut,
  onToggleSleevecut,
  sleevecutAllowed,
  sleevecutNotAllowedMessage,
  onClearSelection,
  monedaCodigo,
}: StepSelectProductProps) {
  const selectedCount = selectedRowIds.size;

  return (
    <div className="space-y-4 mt-2">
      <div
        className="flex flex-col md:flex-row gap-3 md:items-center"
        role="search"
        aria-label="Buscar productos"
      >
        <div className="flex-1">
          <FormInput
            placeholder="Buscar por nombre, descripción, código o código Proscai..."
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            aria-label="Buscar productos"
          />
        </div>
      </div>

      <div
        className="max-h-88 overflow-y-auto custom-scrollbar space-y-2 pr-1"
        role="list"
        aria-label="Productos"
      >
        {pinnedRows.map((row) => (
          <AddProductsSelectableItem
            key={row.id}
            row={row}
            isSelected
            isAlreadyAdded={false}
            onToggle={onToggleRow}
            monedaCodigo={monedaCodigo}
          />
        ))}

        {pinnedRows.length > 0 && (
          <div className="pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Resultados de la búsqueda
          </div>
        )}

        {isSearchError ? (
          <div
            role="alert"
            className="rounded-xl border border-red-100 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
          >
            {searchRejection ? (
              `No se pudieron buscar los productos: ${searchRejection}`
            ) : (
              <>
                No se pudieron buscar los productos.{" "}
                <button
                  type="button"
                  onClick={onRetrySearch}
                  className="font-semibold underline cursor-pointer"
                >
                  Reintentar
                </button>
              </>
            )}
          </div>
        ) : !hasLoadedSearch ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-400">
            <LoadingSpinnerIcon className="w-4 h-4 animate-spin" aria-hidden="true" />
            Buscando...
          </div>
        ) : resultRows.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            {searchTerm
              ? "No se encontraron productos."
              : pinnedRows.length > 0
                ? "No hay más productos disponibles."
                : "No hay productos disponibles. Revisa Configuración > Productos."}
          </p>
        ) : (
          <div
            aria-busy={isSearching || undefined}
            className={`space-y-2 transition-opacity ${isSearching ? "opacity-60" : ""}`}
          >
            {resultRows.map((row) => (
              <AddProductsSelectableItem
                key={row.id}
                row={row}
                isSelected={false}
                isAlreadyAdded={false}
                onToggle={onToggleRow}
                monedaCodigo={monedaCodigo}
              />
            ))}
          </div>
        )}
      </div>

      {hasLoadedSearch && !isSearchError && isSearchTruncated && (
        <p
          role="note"
          aria-live="polite"
          className="rounded-xl border border-amber-200 dark:border-amber-500/20 bg-amber-50 dark:bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-300"
        >
          Se muestran los primeros {QUOTE_PRODUCT_SEARCH_LIMIT} productos. Escribe más del
          nombre, el código o el código Proscai para encontrar el que buscas.
        </p>
      )}

      <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-white/10">
        <div className="flex items-center gap-4 flex-wrap">
          <label
            className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none"
            htmlFor="select-product-bordados"
          >
            <input
              id="select-product-bordados"
              type="checkbox"
              checked={hasEmbroidery}
              onChange={(event) => onToggleEmbroidery(event.target.checked)}
              className="w-4 h-4 rounded border-slate-300"
            />
            Agregar Bordado
          </label>
          <label
            className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer select-none"
            htmlFor="select-product-reflejante"
          >
            <input
              id="select-product-reflejante"
              type="checkbox"
              checked={hasReflective}
              onChange={(event) => onToggleReflective(event.target.checked)}
              className="w-4 h-4 rounded border-slate-300"
            />
            Agregar Reflejante
          </label>
          <SleevecutCheckbox
            id="select-product-corte-manga"
            checked={hasSleevecut}
            onChange={onToggleSleevecut}
            allowed={sleevecutAllowed}
            notAllowedMessage={sleevecutNotAllowedMessage}
          />
        </div>
        {selectedCount > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Quitar selección de todos los productos"
              title="Quitar selección"
              className="flex items-center justify-center w-6 h-6 rounded-full text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10 dark:hover:text-rose-400 transition-colors cursor-pointer"
            >
              <RejectIcon className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="text-xs font-semibold text-sky-600 dark:text-sky-400" aria-live="polite">
              {selectedCount} {plural(selectedCount, "producto seleccionado", "productos seleccionados")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
});
