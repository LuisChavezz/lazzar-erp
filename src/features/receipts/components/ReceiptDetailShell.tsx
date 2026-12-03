"use client";

import { receiptFacturas, type ReceiptDetail, type ReceiptDetailLine } from "../interfaces/receipt.interface";
import { StatusBadge } from "@/src/components/StatusBadge";
import { InfoTile, InfoTileGrid } from "@/src/components/DetailDialogPrimitives";
import { RECEIPT_STATUS_CONFIG } from "../constants/receiptStatus";
import { SkuCode } from "@/src/components/SkuCode";
import { hasLineCode } from "@/src/utils/sku";
import { formatCantidadRecibida, totalCantidadRecibida } from "../utils/receiptQuantities";
import { CancellationInfo } from "@/src/components/CancellationInfo";
import { isReceiptCancelled } from "../utils/receiptPdf";

// ── Shell presentacional compartido del detalle de recepción ──────────────────
// Recibe un `ReceiptDetail` YA CARGADO (no hace fetch — eso vive en el diálogo
// de cada consumidor) y renderiza la estructura común: rejilla de encabezado +
// tabla de líneas de detalle. Es totalmente genérico: no toma ninguna decisión
// sobre `tipo_origen`, ni sobre campos específicos de OC/OP, ni sobre
// transportista/ubicación. Esas decisiones las compone cada consumidor mediante
// `headerFields` y banderas explícitas como `showRemisionFactura`.

interface ReceiptDetailShellProps {
  receipt: ReceiptDetail;
  headerFields: Array<{ label: string; value: string }>;
  /** Muestra la sección Remisión / Factura de referencia (relevante en OC). */
  showRemisionFactura?: boolean;
}

// ── Sub-componentes ────────────────────────────────────────────────────────────

/** Lote / serie de una línea como mini-pill (el id que manda el backend); se omite si no lo trae. */
const LinePill = ({ label, value }: { label: string; value: number | null | undefined }) =>
  value ? (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
      <span className="text-slate-400 dark:text-slate-500">{label}</span>
      <span className="font-mono">{value}</span>
    </span>
  ) : null;

/**
 * Productos recibidos como tabla compacta: SKU, producto y cantidad en una
 * línea por renglón, con letra chica y la cantidad alineada a la derecha para
 * leerla de un vistazo. La columna SKU solo aparece si algún renglón lo trae.
 */
const DetalleList = ({ detalles }: { detalles: ReceiptDetailLine[] }) => {
  if (detalles.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 dark:border-white/10 px-4 py-6 text-center text-sm text-slate-400 dark:text-slate-500">
        Esta recepción no tiene líneas de detalle.
      </p>
    );
  }

  const showSku = hasLineCode(detalles);
  const TH = "px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400";

  return (
    <div className="max-h-80 overflow-auto rounded-xl border border-slate-200 dark:border-white/10">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-800">
          <tr>
            {showSku && <th className={`${TH} text-left`}>SKU</th>}
            <th className={`${TH} text-left`}>Producto</th>
            <th className={`${TH} text-right`}>Recibido</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-white/5">
          {detalles.map((linea) => (
            <tr key={linea.id} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
              {showSku && (
                <td className="px-3 py-2 align-top">
                  <SkuCode linea={linea} />
                </td>
              )}
              <td className="px-3 py-2 align-top">
                <p className="text-slate-600 dark:text-slate-300 line-clamp-2" title={linea.producto_nombre}>
                  {linea.producto_nombre}
                </p>
                {(linea.lote || linea.serie) && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    <LinePill label="Lote" value={linea.lote} />
                    <LinePill label="Serie" value={linea.serie} />
                  </div>
                )}
              </td>
              <td className="px-3 py-2 text-right text-sm font-semibold tabular-nums text-slate-900 dark:text-white whitespace-nowrap align-top">
                {formatCantidadRecibida(linea.cantidad_recibida)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// ── Componente principal ──────────────────────────────────────────────────────

export function ReceiptDetailShell({
  receipt,
  headerFields,
  showRemisionFactura = false,
}: ReceiptDetailShellProps) {
  const showRemisionFacturaSection =
    showRemisionFactura && (receipt.remision !== null || receipt.factura_referencia !== null);

  // Resumen de lo recibido: cuántas líneas y cuántas piezas en total.
  const totalRecibido = totalCantidadRecibida(receipt.detalles);
  const lineas = receipt.detalles.length;

  return (
    <div className="space-y-4">
      {/* Resumen: estatus y totales de un vistazo */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-100 dark:border-sky-500/20 px-4 py-3">
        <StatusBadge status={receipt.estatus_label} config={RECEIPT_STATUS_CONFIG} />
        <div className="flex items-baseline gap-1.5">
          <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatCantidadRecibida(String(totalRecibido))}
          </span>
          <span className="text-xs text-slate-600 dark:text-slate-300">piezas recibidas</span>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 sm:ml-auto">
          {lineas} {lineas === 1 ? "producto" : "productos"}
        </span>
      </div>

      {isReceiptCancelled(receipt) && (
        <CancellationInfo
          title="Recepción cancelada"
          motivo={receipt.motivo_cancelacion}
          fecha={receipt.fecha_cancelacion}
          canceladoPor={receipt.cancelado_por_nombre}
        />
      )}

      {/* Información general (+ remisión / factura en OC) */}
      <InfoTileGrid>
        {headerFields.map((field) => (
          <InfoTile key={field.label} label={field.label}>
            {field.value}
          </InfoTile>
        ))}
        {showRemisionFacturaSection && (
          <>
            <InfoTile label="Remisión">{receipt.remision || "—"}</InfoTile>
            <InfoTile label={receiptFacturas(receipt).length > 1 ? "Facturas de referencia" : "Factura de referencia"}>
              {receiptFacturas(receipt).join(", ") || "—"}
            </InfoTile>
          </>
        )}
      </InfoTileGrid>

      {/* Líneas de detalle */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
          Productos recibidos
        </h3>
        <DetalleList detalles={receipt.detalles} />
      </div>
    </div>
  );
}
