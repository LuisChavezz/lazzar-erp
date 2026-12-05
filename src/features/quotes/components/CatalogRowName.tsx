import type { CatalogRow } from "../types";

/**
 * Nombre del producto en los pasos del diálogo de productos, con su código
 * Proscai al lado cuando lo tiene: en el catálogo oficial los nombres se
 * repiten entre productos y el código es lo que los distingue (EC-1054).
 */
export function CatalogRowName({ row }: { row: Pick<CatalogRow, "nombre" | "codProscai"> }) {
  return (
    <p className="flex min-w-0 items-baseline gap-2 text-sm font-semibold text-slate-800 dark:text-white">
      <span className="truncate">{row.nombre}</span>
      {row.codProscai && (
        <span
          className="shrink-0 font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400"
          title={`Código Proscai ${row.codProscai}`}
        >
          {row.codProscai}
        </span>
      )}
    </p>
  );
}
