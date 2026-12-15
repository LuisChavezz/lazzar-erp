"use client";

import type { ReactNode } from "react";
import { FolioLink } from "@/src/components/FolioLink";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";
import { productionOrderDetailPath } from "@/src/constants/workOrderRoutes";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";
import {
  entradaConceptOf,
  MATRIX_CONCEPT_FIELD,
  type DigitalStockMatrixConcept,
  type MatrixColor,
  type MatrixOrden,
  type MatrixProduct,
} from "../utils/digitalStockMatrix";

/**
 * Cada concepto con la franja de la lista de Excel de los vendedores: lo que
 * llegará de una orden (producción, compras) en azul, y el total en un plano
 * neutro porque es el resultado de la suma. Los textos van siempre en neutro:
 * el azul de texto es solo para lo accionable.
 */
const CONCEPTS: Record<
  DigitalStockMatrixConcept,
  { label: string; hint: string; rowClassName: string; labelClassName: string; strong: boolean }
> = {
  existencia: {
    label: "Existencia",
    hint: "Piezas en ALM-00, el almacén de surtido de los pedidos.",
    rowClassName: "",
    labelClassName: "text-slate-500 dark:text-slate-400",
    strong: false,
  },
  comprometido: {
    label: "Comprometido",
    hint: "Apartado en pedidos autorizados o en proceso que aún no se surte.",
    rowClassName: "",
    labelClassName: "text-amber-700 dark:text-amber-400",
    strong: false,
  },
  disponible: {
    label: "Disponible",
    hint: "Lo que se puede vender hoy: existencia en ALM-00 menos lo comprometido en pedidos.",
    rowClassName: "",
    labelClassName: "font-semibold text-slate-900 dark:text-white",
    strong: true,
  },
  produccion: {
    label: "Producción",
    hint: "Piezas de órdenes de producción (OP) abiertas que todavía no llegan.",
    rowClassName: "bg-blue-50 dark:bg-blue-500/10",
    labelClassName: "text-slate-700 dark:text-slate-200",
    strong: false,
  },
  compras: {
    label: "Compras",
    hint: "Piezas de órdenes de compra (OC) abiertas que todavía no llegan.",
    rowClassName: "bg-blue-50 dark:bg-blue-500/10",
    labelClassName: "text-slate-700 dark:text-slate-200",
    strong: false,
  },
  total: {
    label: "Total",
    hint: "Disponible + producción + compras: lo que habrá cuando llegue lo pendiente.",
    rowClassName: "bg-slate-100 dark:bg-white/[0.07]",
    labelClassName: "font-semibold text-slate-900 dark:text-white",
    strong: true,
  },
};

/** Celda de cantidad: el faltante (negativo) se marca en la celda entera, como en la lista de Excel. */
const quantityCellClass = (value: number | undefined): string =>
  value !== undefined && value < 0 ? "bg-red-50 dark:bg-red-500/15" : "";

/** Cero en gris (para que lo que sí hay resalte, sin perder legibilidad), negativo en rojo como faltante. */
function Quantity({ value, strong }: { value: number; strong: boolean }) {
  if (value < 0) {
    return (
      <span className="font-bold text-red-700 dark:text-red-300" title="Faltante">
        {formatExactQuantityValue(value)}
        <span className="sr-only"> (faltante)</span>
      </span>
    );
  }
  if (value === 0) return <span className="text-slate-500 dark:text-slate-400">0</span>;
  return (
    <span className={strong ? "font-bold text-slate-900 dark:text-white" : "font-medium text-slate-800 dark:text-slate-100"}>
      {formatExactQuantityValue(value)}
    </span>
  );
}

const conceptsOf = (color: MatrixColor): DigitalStockMatrixConcept[] => {
  const conEntradas = color.conProduccion || color.conCompras;
  return [
    // Solo con algo comprometido: así se ve por qué lo disponible es menor que lo que hay.
    ...(color.conComprometido ? (["existencia", "comprometido"] as const) : []),
    "disponible",
    ...(color.conProduccion ? (["produccion"] as const) : []),
    ...(color.conCompras ? (["compras"] as const) : []),
    // Sin entradas, el total es igual al disponible: no se repite (como en la lista de Excel).
    ...(conEntradas ? (["total"] as const) : []),
  ];
};

/** Renglón de una orden, por su tipo: OP y OC en la franja azul de "lo que viene", el corte en verde. */
const ORDEN_TIPO: Record<
  MatrixOrden["tipo"],
  { label: string; hint: string; rowClassName: string; href?: (id: number) => string }
> = {
  produccion: {
    label: "Producción",
    hint: "Orden de producción (OP) abierta: piezas que todavía no llegan.",
    rowClassName: CONCEPTS.produccion.rowClassName,
    href: productionOrderDetailPath,
  },
  compra: {
    label: "Compras",
    hint: "Orden de compra (OC) abierta: piezas que todavía no llegan.",
    rowClassName: CONCEPTS.compras.rowClassName,
    href: (id) => purchaseOrderDetailHref(id),
  },
  corte: {
    label: "En corte",
    hint: "Pre-orden en corte: piezas que todavía no son una orden de producción.",
    rowClassName: "bg-emerald-50 dark:bg-emerald-500/10",
  },
};

/** Lo que pinta un renglón: el de un concepto (disponible, total…) o el de una orden. */
interface MatrixRowModel {
  key: string;
  label: string;
  hint: string;
  rowClassName: string;
  labelClassName: string;
  strong: boolean;
  /** Cifra de una talla; `undefined` si el color no tiene esa talla. */
  valueFor: (sizeKey: string) => number | undefined;
  total: number;
  entrega: ReactNode;
  orden: ReactNode;
}

const fechaEntrega = (fecha: string | null): string => (fecha ? formatShortCalendarDate(fecha) : "Sin fecha");

const conceptRow = (
  color: MatrixColor,
  concept: DigitalStockMatrixConcept,
  extra: Pick<MatrixRowModel, "entrega" | "orden"> = { entrega: null, orden: null },
): MatrixRowModel => {
  const meta = CONCEPTS[concept];
  const field = MATRIX_CONCEPT_FIELD[concept];
  return {
    key: concept,
    label: meta.label,
    hint: meta.hint,
    rowClassName: meta.rowClassName,
    labelClassName: meta.labelClassName,
    strong: meta.strong,
    valueFor: (sizeKey) => color.porTalla.get(sizeKey)?.[field],
    total: color.totales[concept],
    ...extra,
  };
};

/**
 * Renglones de un color. Con las órdenes del backend (`?agrupar=producto`),
 * una por OP/OC con su pendiente por talla, su entrega y su folio, como en la
 * lista de Excel. Sin ellas, producción y compras sumadas, con solo la próxima
 * entrada (su folio abre el detalle del SKU, que lista todas).
 */
const rowsOf = (color: MatrixColor, onViewDetail: (fila: StockDigitalFila) => void): MatrixRowModel[] => {
  const base: DigitalStockMatrixConcept[] = [
    ...(color.conComprometido ? (["existencia", "comprometido"] as const) : []),
    "disponible",
  ];

  if (color.ordenes) {
    const ordenes = color.ordenes.map((orden): MatrixRowModel => {
      const tipo = ORDEN_TIPO[orden.tipo];
      const folio = orden.folio ?? `#${orden.id}`;
      return {
        key: orden.key,
        label: tipo.label,
        hint: tipo.hint,
        rowClassName: tipo.rowClassName,
        labelClassName: "text-slate-700 dark:text-slate-200",
        strong: false,
        valueFor: (sizeKey) => (color.porTalla.has(sizeKey) ? orden.porTalla.get(sizeKey) ?? 0 : undefined),
        total: orden.total,
        entrega: fechaEntrega(orden.fecha),
        orden: tipo.href ? (
          <FolioLink
            href={tipo.href(orden.id)}
            title={tipo.hint}
            className="font-mono font-semibold"
            plainClassName="text-slate-700 dark:text-slate-200"
          >
            {folio}
          </FolioLink>
        ) : (
          <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{folio}</span>
        ),
      };
    });
    return [
      ...base.map((concept) => conceptRow(color, concept)),
      ...ordenes,
      // Sin órdenes, el total es igual al disponible: no se repite (como en la lista de Excel).
      ...(ordenes.length > 0 ? [conceptRow(color, "total")] : []),
    ];
  }

  const entrada = color.proximaEntrada;
  const entradaConcept = entradaConceptOf(color);
  return conceptsOf(color).map((concept) =>
    entrada && concept === entradaConcept
      ? conceptRow(color, concept, {
          entrega: fechaEntrega(entrada.fecha),
          orden: (
            <button
              type="button"
              onClick={() => onViewDetail(entrada.fila)}
              title="Ver todas las órdenes y pedidos de este SKU"
              className={`font-semibold ${entrada.folio ? "font-mono" : ""} ${ACTIONABLE_TEXT_CLASS}`}
            >
              {entrada.folio ?? "Ver órdenes"}
            </button>
          ),
        })
      : conceptRow(color, concept),
  );
};

const CELL = "px-2 py-1.5";

function ColorRows({
  product,
  color,
  onViewDetail,
}: {
  product: MatrixProduct;
  color: MatrixColor;
  onViewDetail: (fila: StockDigitalFila) => void;
}) {
  const rows = rowsOf(color, onViewDetail);

  return (
    <tbody className="border-t border-slate-200 dark:border-white/10">
      {rows.map((row, index) => (
        <tr key={row.key} className={row.rowClassName}>
          {index === 0 && (
            <th
              scope="rowgroup"
              rowSpan={rows.length}
              className="sticky left-0 z-10 bg-white dark:bg-zinc-900 px-3 sm:px-4 py-1.5 text-left align-top font-normal border-r border-slate-200 dark:border-white/10"
            >
              <span className="block font-mono text-xs font-semibold text-slate-900 dark:text-white">{color.codigo}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400 break-words">{color.color}</span>
            </th>
          )}
          <th scope="row" className={`${CELL} sm:px-3 text-left text-xs whitespace-nowrap ${row.labelClassName}`}>
            <span title={row.hint} className="cursor-help uppercase tracking-wide">
              {row.label}
            </span>
          </th>
          {product.tallas.map((talla) => {
            const value = row.valueFor(talla.key);
            return (
              <td key={talla.key} className={`${CELL} text-right tabular-nums ${quantityCellClass(value)}`}>
                {value !== undefined ? (
                  <Quantity value={value} strong={row.strong} />
                ) : (
                  <span className="text-slate-500" title="Este color no tiene esta talla">
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">no aplica</span>
                  </span>
                )}
              </td>
            );
          })}
          <td
            className={`px-3 py-1.5 text-right tabular-nums border-l border-slate-200 dark:border-white/10 ${quantityCellClass(row.total)}`}
          >
            <Quantity value={row.total} strong />
          </td>
          <td className={`${CELL} sm:px-3 whitespace-nowrap text-xs tabular-nums text-slate-700 dark:text-slate-200`}>
            {row.entrega}
          </td>
          <td className={`${CELL} sm:px-3 whitespace-nowrap text-xs`}>{row.orden}</td>
          {/* Absorbe el ancho sobrante: tallas, total y orden quedan juntas a la izquierda. */}
          <td aria-hidden="true" />
        </tr>
      ))}
    </tbody>
  );
}

function ProductBlock({
  product,
  onViewDetail,
}: {
  product: MatrixProduct;
  onViewDetail: (fila: StockDigitalFila) => void;
}) {
  const colores = product.colores.length;
  return (
    <section
      aria-labelledby={`stock-producto-${product.key}`}
      className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-900 overflow-hidden"
    >
      {/* La franja oscura es el ancla de cada producto, como en la lista de Excel. */}
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 bg-slate-800 dark:bg-slate-800 px-4 py-2">
        <h3 id={`stock-producto-${product.key}`} className="text-sm font-semibold uppercase tracking-wide text-white">
          {product.nombre}
        </h3>
        <span className="text-xs text-slate-300">
          {[product.categoria, `${colores} ${colores === 1 ? "color" : "colores"}`].filter(Boolean).join(" · ")}
        </span>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-white/[0.03] border-b border-slate-200 dark:border-white/10">
            <tr className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              <th
                scope="col"
                className="sticky left-0 z-10 bg-slate-50 dark:bg-zinc-900 w-28 min-w-28 sm:w-44 sm:min-w-44 px-3 sm:px-4 py-2 text-left border-r border-slate-200 dark:border-white/10"
              >
                Código
              </th>
              <th scope="col" className="w-28 min-w-28 sm:w-32 sm:min-w-32 px-2 sm:px-3 py-2 text-left">
                Tallas
              </th>
              {product.tallas.map((talla) => (
                <th key={talla.key} scope="col" className="w-14 min-w-14 px-2 py-2 text-right text-slate-800 dark:text-slate-100">
                  {talla.nombre}
                </th>
              ))}
              <th
                scope="col"
                className="w-20 min-w-20 px-3 py-2 text-right text-slate-800 dark:text-slate-100 border-l border-slate-200 dark:border-white/10"
              >
                Total
              </th>
              <th scope="col" className="w-24 min-w-24 px-2 sm:px-3 py-2 text-left">
                Entrega
              </th>
              <th scope="col" className="w-28 min-w-28 px-2 sm:px-3 py-2 text-left">
                Orden
              </th>
              <th scope="col" aria-hidden="true" />
            </tr>
          </thead>
          {product.colores.map((color) => (
            <ColorRows key={color.key} product={product} color={color} onViewDetail={onViewDetail} />
          ))}
        </table>
      </div>
    </section>
  );
}

interface DigitalStockMatrixProps {
  products: MatrixProduct[];
  onViewDetail: (fila: StockDigitalFila) => void;
}

/**
 * La lista de existencias como la leen los vendedores: un bloque por producto,
 * un renglón por color y las tallas en columnas, con lo disponible hoy, lo que
 * viene de producción y compras, y cuándo y con qué orden llega. El folio abre
 * el detalle del SKU, con todas sus órdenes y los pedidos que lo comprometen.
 */
export function DigitalStockMatrix({ products, onViewDetail }: DigitalStockMatrixProps) {
  return (
    <div className="space-y-4">
      {products.map((product) => (
        <ProductBlock key={product.key} product={product} onViewDetail={onViewDetail} />
      ))}
    </div>
  );
}
