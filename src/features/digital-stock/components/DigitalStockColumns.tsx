"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { textOrDash } from "@/src/components/DetailDialogPrimitives";
import {
  ColorHeaderFilter,
  SizeHeaderFilter,
} from "@/src/features/products/components/CatalogHeaderFilters";
import { DigitalStockProximaEntrada } from "./DigitalStockProximaEntrada";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";
import {
  EXISTENCIA_ALM00_LABEL,
  existenciaAlm00Hint,
  type DigitalStockModule,
} from "../constants/digitalStockTable";
import { useDigitalStockRowActionsContext } from "../hooks/useDigitalStockRowActions";
import { DigitalStockQuantity } from "./DigitalStockQuantity";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";

/** SKU: abre el detalle (el diálogo vive en la lista y llega por contexto). */
const SkuCell = ({ fila }: { fila: StockDigitalFila }) => {
  const { onViewDetail } = useDigitalStockRowActionsContext();
  return (
    <button
      type="button"
      onClick={() => onViewDetail(fila)}
      title="Ver detalle"
      className={`font-mono text-xs font-semibold text-left ${ACTIONABLE_TEXT_CLASS}`}
    >
      {fila.sku}
    </button>
  );
};

type QuantityKey =
  | "existencia_real"
  | "comprometido"
  | "en_produccion"
  | "en_compra"
  | "disponible_hoy"
  | "disponible_digital";

/**
 * Ancho (px) de cada cantidad, con relleno compacto (`meta.compactPadding`, 8px
 * por lado): la palabra más larga de su encabezado, medida con la fuente real
 * a 1440px ("COMPROMETIDO" ≈ 109px, "DISPONIBLE" ≈ 78px), más el relleno; el
 * encabezado se parte en dos renglones. Las cifras caben de sobra. Con los
 * anchos de las demás columnas, las doce suman 1217px, el ancho de la tabla a
 * 1440px con el menú lateral contraído (EC-1070).
 */
const QUANTITY_SIZES: Record<QuantityKey, number> = {
  existencia_real: 94,
  comprometido: 127,
  en_produccion: 106,
  en_compra: 76,
  disponible_hoy: 96,
  disponible_digital: 96,
};

const quantityColumn = (
  key: QuantityKey,
  label: string,
  options: { title?: string; shortageWhenNegative?: boolean; hideOnMobile?: boolean } = {},
): ColumnDef<StockDigitalFila> => ({
  id: key,
  accessorKey: key,
  size: QUANTITY_SIZES[key],
  meta: { align: "right", label, hideOnMobile: options.hideOnMobile, compactPadding: true },
  header: () => (
    <span title={options.title} className={options.title ? "cursor-help" : undefined}>
      {label}
    </span>
  ),
  cell: ({ row }) => (
    <DigitalStockQuantity
      value={row.original[key]}
      shortageWhenNegative={options.shortageWhenNegative}
    />
  ),
});

/**
 * Columnas del stock digital del módulo que monta la pantalla (`module` decide
 * la explicación de la existencia ALM-00). El detalle llega a la celda del SKU
 * por contexto, no por aquí. Sin orden (`meta.serverSort`): el endpoint ordena
 * siempre por SKU. Categoría, color y talla filtran en el servidor
 * (`meta.serverFilter`) con opciones de sus catálogos, nunca de las filas.
 */
export const getDigitalStockColumns = ({
  module,
}: {
  module: DigitalStockModule;
}): ColumnDef<StockDigitalFila>[] => [
  {
    id: "sku",
    accessorKey: "sku",
    header: "SKU",
    size: 120,
    meta: { label: "SKU" },
    cell: ({ row }) => <SkuCell fila={row.original} />,
  },
  {
    id: "producto",
    accessorKey: "producto_nombre",
    header: "Producto",
    // Cede su ancho a las cantidades; trunca con el nombre completo en `title`.
    size: 120,
    meta: { label: "Producto" },
    cell: ({ row }) => (
      <span
        className="block max-w-64 truncate text-slate-700 dark:text-slate-200"
        title={row.original.producto_nombre}
      >
        {textOrDash(row.original.producto_nombre)}
      </span>
    ),
  },
  {
    id: "categoria",
    accessorFn: (row) => row.categoria_nombre ?? "",
    // Sin filtro en el encabezado: el tipo (categoría) se elige en la barra de
    // filtros, compartida por las dos vistas.
    header: "Categoría",
    size: 112,
    meta: {
      label: "Categoría",
      hideOnMobile: true,
      compactPadding: true,
    },
    cell: ({ row }) => (
      <span
        className="block truncate text-slate-500 dark:text-slate-400"
        title={row.original.categoria_nombre ?? undefined}
      >
        {textOrDash(row.original.categoria_nombre)}
      </span>
    ),
  },
  {
    id: "color",
    accessorKey: "color",
    header: ({ column }) => <ColorHeaderFilter column={column} title="Color" />,
    size: 100,
    meta: { label: "Color", serverFilter: "color", compactPadding: true },
    cell: ({ row }) => (
      <span
        className="block truncate text-slate-500 dark:text-slate-400"
        title={row.original.color}
      >
        {textOrDash(row.original.color)}
      </span>
    ),
  },
  {
    id: "talla",
    accessorFn: (row) => row.talla ?? "",
    header: ({ column }) => <SizeHeaderFilter column={column} title="Talla" />,
    size: 80,
    meta: { label: "Talla", serverFilter: "talla", compactPadding: true },
    cell: ({ row }) => (
      <span
        className="block truncate text-slate-500 dark:text-slate-400"
        title={row.original.talla ?? undefined}
      >
        {textOrDash(row.original.talla)}
      </span>
    ),
  },
  quantityColumn("existencia_real", EXISTENCIA_ALM00_LABEL, { title: existenciaAlm00Hint(module) }),
  quantityColumn("comprometido", "Comprometido", {
    title: "Pedidos autorizados o en proceso: lo pedido menos lo ya surtido por picking.",
  }),
  quantityColumn("en_produccion", "En producción", {
    title: "OP abiertas: cantidad menos lo recibido.",
    hideOnMobile: true,
  }),
  quantityColumn("en_compra", "En compra", {
    title: "OC autorizadas o parcialmente recibidas: cantidad menos lo recibido.",
    hideOnMobile: true,
  }),
  quantityColumn("disponible_hoy", "Disponible hoy", {
    title: "Existencia ALM-00 menos lo comprometido.",
  }),
  quantityColumn("disponible_digital", "Disponible digital", {
    title:
      "Existencia ALM-00 + en producción + en compra − comprometido. En rojo: faltante (lo comprometido no alcanza ni con lo que viene).",
    shortageWhenNegative: true,
  }),
  {
    id: "proxima_entrada",
    accessorKey: "proxima_entrada",
    header: "Próxima entrada",
    size: 90,
    meta: { label: "Próxima entrada", hideOnMobile: true, compactPadding: true },
    cell: ({ row }) => {
      const { proxima_entrada: fecha, proxima_entrada_folio: folio, proxima_entrada_tipo: tipo } = row.original;
      return fecha || folio ? (
        <span className="text-slate-700 dark:text-slate-200">
          <DigitalStockProximaEntrada fecha={fecha} folio={folio ?? null} tipo={tipo ?? null} />
        </span>
      ) : (
        <span className="text-slate-400 dark:text-slate-500">—</span>
      );
    },
  },
];
