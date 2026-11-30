"use client";

import { useRef, type Key, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

interface RfidVirtualTableProps<T> {
  /** Nombre accesible de la tabla. */
  label: string;
  columns: readonly { header: string; className: string }[];
  rows: readonly T[];
  /** Cuántas filas hay en total, también las que faltan por cargar. Por defecto, las de `rows`. */
  totalRows?: number;
  getRowKey: (row: T) => Key;
  /** Las celdas (`<td>`) de una fila, una por columna. */
  renderCells: (row: T) => ReactNode;
  /** Alto aproximado de una fila; el real se mide al pintarla. */
  estimatedRowHeight: number;
  /** Alto máximo y, si hace falta, tamaño de texto. */
  className: string;
}

/**
 * Tabla de los encuadres RFID que solo pinta las filas visibles (una tarima
 * puede pasar de mil lecturas). Es una `<table>` de verdad, con encabezado fijo:
 * dos filas vacías ocupan el alto de lo que no se pinta, y
 * `aria-rowcount`/`aria-rowindex` dicen cuántas filas hay y cuál es cada una.
 *
 * Es propia de esta pantalla: `LineItemsTable` es para listados cortos y no
 * expone su contenedor de scroll. Anchos fijos (`table-fixed`) para que las
 * columnas no cambien al desplazarse.
 */
export function RfidVirtualTable<T>({
  label,
  columns,
  rows,
  totalRows = rows.length,
  getRowKey,
  renderCells,
  estimatedRowHeight,
  className,
}: RfidVirtualTableProps<T>) {
  // Opt-out del React Compiler: `useVirtualizer` retorna funciones internas
  // que el compilador no puede memoizar de forma segura.
  "use no memo";

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimatedRowHeight,
    overscan: 10,
    // El alto medido es de la lectura, no de su posición: las nuevas entran arriba.
    getItemKey: (index) => (rows[index] === undefined ? index : getRowKey(rows[index])),
  });
  const items = virtualizer.getVirtualItems();
  const before = items[0]?.start ?? 0;
  const after = virtualizer.getTotalSize() - (items.at(-1)?.end ?? 0);

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={label}
      tabIndex={0}
      className={`overflow-auto rounded-xl border border-slate-100 dark:border-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 ${className}`}
    >
      <table aria-label={label} aria-rowcount={Math.max(totalRows, rows.length) + 1} className="w-full table-fixed">
        <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-zinc-800">
          <tr aria-rowindex={1} className="text-left text-xs text-slate-500 dark:text-slate-400">
            {columns.map((column) => (
              <th key={column.header} scope="col" className={`px-3 py-2 font-medium ${column.className}`}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <SpacerRow height={before} colSpan={columns.length} />
          {items.map((item) => {
            const row = rows[item.index];
            // El índice puede venir de una lista más larga en el render en que se encoge.
            if (row === undefined) return null;
            return (
              <tr
                key={item.key}
                ref={virtualizer.measureElement}
                data-index={item.index}
                aria-rowindex={item.index + 2}
                className="border-b border-slate-100 dark:border-white/5"
              >
                {renderCells(row)}
              </tr>
            );
          })}
          <SpacerRow height={after} colSpan={columns.length} />
        </tbody>
      </table>
    </div>
  );
}

/** Ocupa el alto de las filas que no se pintan. */
function SpacerRow({ height, colSpan }: { height: number; colSpan: number }) {
  if (height <= 0) return null;
  return (
    <tr aria-hidden="true">
      <td colSpan={colSpan} className="p-0" style={{ height }} />
    </tr>
  );
}
