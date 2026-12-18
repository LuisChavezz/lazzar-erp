"use client";

import { InventariosIcon } from "@/src/components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import {
  EmptyLines,
  HeaderStat,
  HeaderStatRow,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import { formatLocalDate } from "@/src/utils/formatDate";
import { productCodesText, productCodesTitle } from "@/src/utils/productCodes";
import { useSizeOrderCatalog } from "@/src/features/sizes/hooks/useSizeOrderCatalog";
import { sortBySizeOrder } from "@/src/features/sizes/utils/sizeOrder";
import { sizeCatalogGateState } from "@/src/features/sizes/utils/sizeCatalogGate";
import { SizeCatalogGateNotice } from "@/src/features/sizes/components/SizeCatalogGateNotice";
import type {
  InventoryPipelineOrder,
  InventoryPipelineRow,
  InventoryPipelineSize,
} from "../interfaces/inventory-pipeline.interface";

/**
 * Desglose por talla, de chica a grande. "Total" es el `total_por_talla` del backend (disponible +
 * en OP) y NO incluye compras, que van en su propia columna (EC-684). Lo
 * pendiente de compra sin talla (renglones de OC sin variante) va en una fila
 * "Sin talla" aparte, solo si lo hay; ahí disponible, OP y total no aplican.
 *
 * El orden es el del catálogo de tallas (`sortBySizeOrder`), que es el mismo
 * orden canónico con que el backend arma el reporte (EC-1080). No basta con el
 * orden de llegada: las tallas vienen como LLAVES de cuatro objetos, JS adelanta
 * las llaves numéricas (`"8"`, `"10"`) al parsear el JSON, y una talla que solo
 * aparece en compras quedaría al final de la unión. `"N/A"` no está en el
 * catálogo y va al final. Por lo mismo, sin catálogo no hay filas: mientras
 * carga o si falla se muestra `SizeCatalogGateNotice`.
 */
export const TallasTable = ({
  tallas,
  comprasSinTalla,
  showCompras,
}: {
  tallas: InventoryPipelineSize[];
  comprasSinTalla: number;
  /** `false` si la respuesta no trae `compras_por_talla`: sin columna de compras. */
  showCompras: boolean;
}) => {
  const { sizeOrderCatalog, hasLoaded, isInitialError, isFetching, refetch } = useSizeOrderCatalog();
  if (tallas.length === 0 && comprasSinTalla <= 0) {
    return <EmptyLines>Este producto no tiene desglose por talla.</EmptyLines>;
  }
  const catalogState = sizeCatalogGateState({ hasLoaded, isInitialError });
  if (catalogState !== "ready") {
    return <SizeCatalogGateNotice state={catalogState} onRetry={() => void refetch()} isRetrying={isFetching} />;
  }

  return (
    <LineItemsTable
      head={
        <>
          <th className="px-3 py-2 font-medium">Talla</th>
          <th className="px-3 py-2 font-medium text-right">Disponible</th>
          <th className="px-3 py-2 font-medium text-right">En OP</th>
          <th className="px-3 py-2 font-medium text-right">Total (disp. + OP)</th>
          {showCompras && <th className="px-3 py-2 font-medium text-right">Compras pendientes</th>}
        </>
      }
    >
      {sortBySizeOrder(tallas, sizeOrderCatalog, (talla) => talla.talla).map((talla) => (
        <tr key={talla.talla} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
          <td className="px-3 py-2 text-slate-700 dark:text-slate-200">{talla.talla}</td>
          <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
            {formatExactQuantityValue(talla.disponible)}
          </td>
          <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
            {formatExactQuantityValue(talla.enOp)}
          </td>
          <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
            {formatExactQuantityValue(talla.total)}
          </td>
          {showCompras && (
            <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
              {formatExactQuantityValue(talla.compras ?? 0)}
            </td>
          )}
        </tr>
      ))}
      {comprasSinTalla > 0 && (
        <tr className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
          <td className="px-3 py-2 italic text-slate-500 dark:text-slate-400">Sin talla</td>
          <td className="px-3 py-2 text-right text-slate-400 dark:text-slate-500">—</td>
          <td className="px-3 py-2 text-right text-slate-400 dark:text-slate-500">—</td>
          <td className="px-3 py-2 text-right text-slate-400 dark:text-slate-500">—</td>
          <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300">
            {formatExactQuantityValue(comprasSinTalla)}
          </td>
        </tr>
      )}
    </LineItemsTable>
  );
};

/**
 * Órdenes abiertas (OP u OC). El backend no manda id ni cantidad por orden, así
 * que el folio no enlaza a nada y no hay columna de cantidad. `estatus` es el
 * `estatus_display` tal cual: texto plano, sin `StatusBadge` (no hay código de
 * estatus con el cual colorear).
 */
const OrdenesTable = ({
  ordenes,
  emptyMessage,
}: {
  ordenes: InventoryPipelineOrder[];
  emptyMessage: string;
}) => {
  if (ordenes.length === 0) {
    return <EmptyLines>{emptyMessage}</EmptyLines>;
  }

  return (
    <LineItemsTable
      head={
        <>
          <th className="px-3 py-2 font-medium">Folio</th>
          <th className="px-3 py-2 font-medium">Estatus</th>
          <th className="px-3 py-2 font-medium">Entrega estimada</th>
          <th className="px-3 py-2 font-medium">Comentarios</th>
        </>
      }
    >
      {ordenes.map((orden, index) => (
        // Sin id en el contrato y el folio puede ser `null` (OC sin folio
        // asignado todavía): el índice desempata.
        <tr
          key={`${orden.folio ?? ""}-${index}`}
          className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
        >
          <td className="px-3 py-2 font-mono text-slate-700 dark:text-slate-200">
            {textOrDash(orden.folio)}
          </td>
          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{textOrDash(orden.estatus)}</td>
          <td className="px-3 py-2 tabular-nums text-slate-600 dark:text-slate-300">
            {formatLocalDate(orden.fechaEntregaEstimada)}
          </td>
          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
            {textOrDash(orden.comentarios)}
          </td>
        </tr>
      ))}
    </LineItemsTable>
  );
};

interface InventoryPipelineDetailDialogProps {
  /** La fila ya cargada por el listado: el reporte no tiene endpoint de
   *  detalle, así que el diálogo no hace fetch propio. */
  row: InventoryPipelineRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function InventoryPipelineDetailDialog({
  row,
  open,
  onOpenChange,
}: InventoryPipelineDetailDialogProps) {
  return (
    <MainDialog
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="820px"
      showCloseButton={true}
      title={
        <div className="flex items-center gap-2.5 pr-8">
          <InventariosIcon className="w-5 h-5 text-sky-500 shrink-0" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">
              {textOrDash(row.descripcion)}
            </p>
            <p
              className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5"
              title={productCodesTitle(row.codigo, row.codProscai) || undefined}
            >
              {textOrDash(productCodesText(row.codigo, row.codProscai))}
            </p>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5">
          <HeaderStatRow>
            <HeaderStat label="Disponible">{formatExactQuantityValue(row.disponible)}</HeaderStat>
            <HeaderStat label="En OP">{formatExactQuantityValue(row.enOp)}</HeaderStat>
            <HeaderStat label="Total (disp. + OP)" bold>
              {formatExactQuantityValue(row.total)}
            </HeaderStat>
            <HeaderStat label="Compras pendientes">
              {formatExactQuantityValue(row.comprasPendientes)}
            </HeaderStat>
          </HeaderStatRow>
        </div>

        <div>
          <SectionTitle>Por talla</SectionTitle>
          <TallasTable
            tallas={row.tallas}
            comprasSinTalla={row.comprasSinTalla}
            showCompras={row.comprasPorTallaDisponible}
          />
        </div>

        <div>
          <SectionTitle>Órdenes de producción abiertas</SectionTitle>
          <OrdenesTable
            ordenes={row.ordenesProduccion}
            emptyMessage="No hay órdenes de producción abiertas para este producto."
          />
        </div>

        <div>
          <SectionTitle>Órdenes de compra abiertas</SectionTitle>
          {row.comprasPendientes > 0 && row.comprasPorTallaDisponible && (
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
              Las compras pendientes ({formatExactQuantityValue(row.comprasPendientes)}) se desglosan
              por talla solo en los renglones comprados por SKU
              {row.comprasSinTalla > 0 ? "; el resto aparece como «Sin talla»." : "."}
            </p>
          )}
          <OrdenesTable
            ordenes={row.ordenesCompra}
            emptyMessage="No hay órdenes de compra abiertas para este producto."
          />
        </div>
      </div>
    </MainDialog>
  );
}
