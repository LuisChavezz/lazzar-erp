"use client";

import { FormSelect } from "@/src/components/FormSelect";
import { QuickFilterChips } from "@/src/components/QuickFilterChips";
import type { Branch } from "@/src/features/branches/interfaces/branch.interface";
import { useProductCategories } from "@/src/features/product-categories/hooks/useProductCategories";
import { digitalStockSucursalId } from "../utils/digitalStockBranch";
import {
  DIGITAL_STOCK_ALL_BRANCHES,
  DIGITAL_STOCK_SOLO_ALL,
  DIGITAL_STOCK_SOLO_CHIPS,
  DIGITAL_STOCK_SOLO_VALUES,
  type DigitalStockFilterKey,
  type DigitalStockFilterValues,
  type DigitalStockSoloValue,
} from "../constants/digitalStockTable";

const OPTION_CLS = "text-slate-900 dark:text-white bg-white dark:bg-zinc-900";

const isSoloValue = (value: string): value is DigitalStockSoloValue =>
  (DIGITAL_STOCK_SOLO_VALUES as readonly string[]).includes(value);

const CHIPS = [
  { key: DIGITAL_STOCK_SOLO_ALL, label: "Todos", dotClassName: "bg-slate-400" },
  ...DIGITAL_STOCK_SOLO_CHIPS.map(({ value, label, dotClassName }) => ({
    key: value,
    label,
    dotClassName,
  })),
];

interface DigitalStockFiltersProps {
  filters: DigitalStockFilterValues;
  setFilter: <K extends DigitalStockFilterKey>(
    key: K,
    value: DigitalStockFilterValues[K] | undefined,
  ) => void;
  branches: Branch[];
  isBranchesLoading: boolean;
  /**
   * Sucursal válida del workspace, la que se preselecciona (EC-1069); `null`
   * sin una. Con ella, elegir "Todas" se guarda en la URL (`?sucursal=todas`)
   * para que la preselección no la vuelva a poner.
   */
  defaultBranchId: number | null;
  /** Hay algo que limpiar: la lista no está en su vista por defecto. */
  hasActiveFilters: boolean;
  /** Vuelve a la vista por defecto: sin filtros ni búsqueda, página 1. */
  onClearFilters: () => void;
}

/**
 * Filtros del stock digital fuera de la tabla: atajos de `?solo=`, tipo
 * (categoría), sucursal y,
 * cuando se llega desde un pedido, el aviso de que solo se ven sus SKUs
 * (`?variantes=`). Todos son del SERVIDOR: cada cambio reescribe la URL y la
 * lista vuelve a la página 1. La búsqueda vive en `DigitalStockSearchBar` y,
 * en la vista por SKU, color y talla en los encabezados de sus columnas. Los atajos no
 * llevan conteo: el endpoint no lo devuelve.
 */
export function DigitalStockFilters({
  filters,
  setFilter,
  branches,
  isBranchesLoading,
  defaultBranchId,
  hasActiveFilters,
  onClearFilters,
}: DigitalStockFiltersProps) {
  const sucursalId = digitalStockSucursalId(filters.sucursal);
  const variantCount = filters.variantes?.length ?? 0;
  // Tipos de prenda, como las pestañas de la lista de Excel: las categorías con
  // línea comercial (las de línea vacía son de materia prima y no tienen stock digital).
  const { categories, isLoading: isCategoriesLoading } = useProductCategories();
  const tipos = categories
    .filter((category) => category.linea !== "")
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const categoriaId = filters.categoria;
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <QuickFilterChips
          label="Mostrar solo"
          chips={CHIPS}
          value={filters.solo ?? DIGITAL_STOCK_SOLO_ALL}
          onChange={(key) => setFilter("solo", isSoloValue(key) ? key : undefined)}
        />

        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <div className="w-full sm:w-56">
            <FormSelect
              label="Tipo"
              value={categoriaId !== undefined ? String(categoriaId) : ""}
              disabled={isCategoriesLoading}
              onChange={(event) => {
                const id = Number(event.target.value);
                setFilter("categoria", Number.isInteger(id) && id > 0 ? id : undefined);
              }}
            >
              <option value="" className={OPTION_CLS}>
                Todos los tipos
              </option>
              {/* Una categoría de la URL que la lista no trae se conserva como
                  opción para que el select no aparente "Todos". */}
              {categoriaId !== undefined && !tipos.some((tipo) => tipo.id === categoriaId) && (
                <option value={String(categoriaId)} className={OPTION_CLS}>
                  Tipo #{categoriaId}
                </option>
              )}
              {tipos.map((tipo) => (
                <option key={tipo.id} value={String(tipo.id)} className={OPTION_CLS}>
                  {tipo.nombre}
                </option>
              ))}
            </FormSelect>
          </div>
          <div className="w-full sm:w-56">
            <FormSelect
              label="Sucursal"
              value={sucursalId !== undefined ? String(sucursalId) : ""}
              disabled={isBranchesLoading}
              onChange={(event) => {
                const id = Number(event.target.value);
                if (Number.isInteger(id) && id > 0) {
                  setFilter("sucursal", id);
                  return;
                }
                setFilter(
                  "sucursal",
                  defaultBranchId !== null ? DIGITAL_STOCK_ALL_BRANCHES : undefined,
                );
              }}
            >
              <option value="" className={OPTION_CLS}>
                Todas las sucursales
              </option>
              {/* Una sucursal de la URL que el catálogo no trae se conserva como
                  opción para que el select no aparente "Todas". */}
              {sucursalId !== undefined &&
                !branches.some((branch) => branch.id === sucursalId) && (
                  <option value={String(sucursalId)} className={OPTION_CLS}>
                    Sucursal #{sucursalId}
                  </option>
                )}
              {branches.map((branch) => (
                <option key={branch.id} value={String(branch.id)} className={OPTION_CLS}>
                  {branch.id === defaultBranchId ? `${branch.nombre} (tu sucursal)` : branch.nombre}
                </option>
              ))}
            </FormSelect>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="mb-3 shrink-0 text-sm font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            >
              Limpiar filtros
            </button>
          )}
        </div>
      </div>
      {variantCount > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-sky-200 dark:border-sky-400/30 bg-sky-50 dark:bg-sky-500/10 px-4 py-2 text-sm text-sky-800 dark:text-sky-200">
          <span>
            Solo {variantCount.toLocaleString("es-MX")}{" "}
            {variantCount === 1 ? "SKU del pedido" : "SKUs del pedido"}.
          </span>
          <button
            type="button"
            onClick={() => setFilter("variantes", undefined)}
            className="font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
          >
            Ver todos los SKUs
          </button>
        </div>
      )}
    </div>
  );
}
