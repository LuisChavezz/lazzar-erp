/**
 * useProductSelection.ts
 * Hook para gestionar la búsqueda y selección de productos dentro del diálogo.
 *
 * Búsqueda en SERVIDOR (EC-1045): el texto viaja debounced como `producto_q`
 * al onboarding de cotización (`solo=productos`, hasta 50), que busca en
 * nombre, descripción, `codigo` y `cod_proscai` (EC-1054/EC-1056). Ya no hay un
 * catálogo completo que filtrar en el cliente.
 *
 * Lo elegido se guarda como objeto COMPLETO (fila + producto con variantes y
 * categoría): los pasos siguientes y la partida lo necesitan, y la búsqueda
 * siguiente puede no incluirlo. Se pinta FIJO arriba (`pinnedRows`), como
 * `PurchaseOrderVariantLinesPicker`; abajo, los resultados sin los fijados.
 */
import { useState } from "react";
import { useServerSearchTerm } from "@/src/hooks/useServerSearchTerm";
import type { QuoteOnboardingProduct } from "../interfaces/quote.interface";
import type { CatalogRow, QuoteItem } from "../types";
import {
  buildInitialSelection,
  quoteProductSearchRejection,
  resolveSelection,
  searchResultRows,
  type SelectedCatalogProduct,
} from "../utils/productSelection";
import { useQuoteOnboardingProductSearch } from "./useQuoteOnboardingData";

/** Retraso de la búsqueda contra el servidor, como los demás buscadores (350 ms). */
const SEARCH_DEBOUNCE_MS = 350;

export interface UseProductSelectionParams {
  initialItem?: QuoteItem | null;
  /** Productos resueltos del formulario: el de la partida en edición sale de aquí. */
  resolvedProductsById: ReadonlyMap<number, QuoteOnboardingProduct>;
  /** Busca solo con el diálogo abierto en la variante catálogo. */
  searchEnabled: boolean;
}

export function useProductSelection({
  initialItem,
  resolvedProductsById,
  searchEnabled,
}: UseProductSelectionParams) {
  const [search, setSearch] = useState("");
  const { term, isDebouncing } = useServerSearchTerm(search, SEARCH_DEBOUNCE_MS);
  const searchQuery = useQuoteOnboardingProductSearch(term, searchEnabled);

  const [selection, setSelection] = useState<ReadonlyMap<number, SelectedCatalogProduct>>(() =>
    buildInitialSelection(initialItem, resolvedProductsById)
  );
  const [openProductId, setOpenProductId] = useState<number | null>(
    initialItem?.productoId ?? null
  );

  const selectedRowIds = new Set(selection.keys());
  // El producto de cada elegido se resuelve en cada render: el de la partida en
  // edición puede llegar después de montar el diálogo.
  const resolvedSelection = resolveSelection(selection, resolvedProductsById);
  const selectedRows: CatalogRow[] = resolvedSelection.map((entry) => entry.row);
  const selectedProducts: QuoteOnboardingProduct[] = resolvedSelection.flatMap((entry) =>
    entry.product ? [entry.product] : []
  );
  const resultRows = searchResultRows(searchQuery.products, selectedRowIds);

  const toggleRow = (row: CatalogRow) => {
    const product = searchQuery.products.find((candidate) => candidate.id === row.id);
    setSelection((prev) => {
      const next = new Map(prev);
      if (next.has(row.id)) {
        next.delete(row.id);
      } else {
        next.set(row.id, { row, product });
      }
      return next;
    });
  };

  const toggleProduct = (id: number) => {
    setOpenProductId((prev) => (prev === id ? null : id));
  };

  const openFirstSelectedProduct = () => {
    setOpenProductId([...selection.keys()][0] ?? null);
  };

  const reset = (item?: QuoteItem | null) => {
    setSearch("");
    setSelection(buildInitialSelection(item, resolvedProductsById));
    setOpenProductId(item?.productoId ?? null);
  };

  const clearSelection = () => {
    setSelection(new Map());
    setOpenProductId(null);
  };

  // Hay una búsqueda en camino (tecleando, o la nueva llave aún sin respuesta):
  // los resultados mostrados son de la anterior.
  const isSearching =
    isDebouncing ||
    searchQuery.isPlaceholderData ||
    (searchQuery.isFetching && !searchQuery.hasLoaded);

  return {
    search,
    setSearch,
    /** Elegidos, fijos arriba aunque la búsqueda actual no los incluya. */
    pinnedRows: selectedRows,
    /** Resultados de la búsqueda sin los elegidos, en el orden del servidor. */
    resultRows,
    selectedRowIds,
    selectedRows,
    /** Productos completos de lo elegido (variantes y categoría). */
    selectedProducts,
    searchTerm: term,
    isSearching,
    // Con `keepPreviousData` la búsqueda anterior sigue a la vista (atenuada) mientras
    // llega la nueva: `hasLoaded` no cuenta los datos de relleno, así que se suman.
    hasLoadedSearch: searchQuery.hasLoaded || searchQuery.isPlaceholderData,
    isSearchError: searchQuery.isInitialError,
    /** Rechazo 4xx de la búsqueda: se muestra sin "Reintentar". */
    searchRejection: searchQuery.isInitialError
      ? quoteProductSearchRejection(searchQuery.error)
      : undefined,
    isSearchTruncated: searchQuery.isTruncated,
    retrySearch: () => void searchQuery.refetch(),
    openProductId,
    setOpenProductId,
    toggleRow,
    toggleProduct,
    openFirstSelectedProduct,
    clearSelection,
    reset,
  };
}
