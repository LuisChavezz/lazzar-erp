"use client";

/**
 * AddProductsSelectableItem.tsx
 * Item de la lista de selección de productos. Es un componente simple y
 * reutilizable que representa una fila seleccionable en el catálogo.
 */
import { CheckCircleIcon } from "@/src/components/Icons";
import type { CatalogRow } from "../types";
import { ProductNameWithCodes } from "@/src/components/ProductNameWithCodes";
import { productLabel } from "@/src/utils/productCodes";
import { formatQuoteAmount } from "../utils/formatQuoteAmount";

interface AddProductsSelectableItemProps {
  row: CatalogRow;
  isSelected: boolean;
  isAlreadyAdded: boolean;
  onToggle: (row: CatalogRow) => void;
  /**
   * Código ISO de la moneda elegida en la cotización: los precios de los pasos
   * se muestran en ella (EC-606). `null` sin moneda elegida: sin símbolo.
   */
  monedaCodigo: string | null;
}

/**
 * `AddProductsSelectableItem`
 * Renderiza la fila del producto con estado seleccionado/no seleccionado
 * y la acción para alternar la selección.
 */
export function AddProductsSelectableItem({
  row,
  isSelected,
  isAlreadyAdded,
  onToggle,
  monedaCodigo,
}: AddProductsSelectableItemProps) {
  return (
    <button
      type="button"
      onClick={() => onToggle(row)}
      disabled={isAlreadyAdded}
      className={`w-full text-left p-3 rounded-2xl border flex gap-3 items-start transition-colors ${
        isAlreadyAdded
          ? "border-slate-100 dark:border-slate-800 bg-slate-50/30 dark:bg-zinc-900/40 opacity-60 cursor-not-allowed"
          : isSelected
          ? "border-sky-200 dark:border-sky-700 bg-sky-50/70 dark:bg-sky-500/10 hover:bg-sky-50 dark:hover:bg-sky-500/20 cursor-pointer"
          : "border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
      }`}
      role="listitem"
      aria-label={`Seleccionar ${productLabel(row.nombre, row.codigo, row.codProscai)}`}
    >
      <div className="pt-0.5">
        <span
          className={`inline-flex items-center justify-center w-5 h-5 rounded-full border ${
            isSelected
              ? "border-sky-300 dark:border-sky-600 bg-sky-100 dark:bg-sky-500/20"
              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-zinc-900"
          }`}
          aria-hidden="true"
        >
          {isSelected && <CheckCircleIcon className="w-4 h-4 text-sky-600" />}
        </span>
      </div>
      <div className="flex-1 min-w-0 grid grid-cols-[1fr_auto] gap-2">
        <div className="min-w-0">
          <ProductNameWithCodes nombre={row.nombre} codigo={row.codigo} codProscai={row.codProscai} />
          {row.descripcion ? (
            <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 line-clamp-2">
              {row.descripcion}
            </p>
          ) : null}
        </div>
        <div className="flex items-end flex-col gap-1">
          {isAlreadyAdded ? (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-medium">
              Ya agregado
            </span>
          ) : (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 font-medium">
              ID: {row.id}
            </span>
          )}
          <span className="text-[11px] text-slate-400 whitespace-nowrap">
            Precio: {formatQuoteAmount(row.precio, monedaCodigo)}
          </span>
        </div>
      </div>
    </button>
  );
}

