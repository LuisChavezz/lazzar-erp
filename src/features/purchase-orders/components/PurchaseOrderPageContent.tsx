"use client";

import { BACK_ARROW_CLASS, BACK_BUTTON_CLASS } from "@/src/components/backButtonClass";
import type React from "react";
import { useState } from "react";
import Link from "next/link";
import { FolioLink } from "@/src/components/FolioLink";
import { useSession } from "next-auth/react";
import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import {
  ArrowLeftIcon,
  CheckCircleIcon,
  ChevronDownIcon,
  EditIcon,
  LockIcon,
  RouteIcon,
} from "@/src/components/Icons";
import { DocChevron, DocEstatusBadge } from "@/src/components/DocEstatusBadge";
import { SkuCode } from "@/src/components/SkuCode";
import { hasLineCode } from "@/src/utils/sku";
import { Button } from "@/src/components/Button";
import { ProcurementRouteSkeleton } from "@/src/components/ProcurementRouteSkeleton";
import { ErrorState } from "@/src/components/ErrorState";
import { StatusBadge } from "@/src/components/StatusBadge";
import {
  EmptyLines,
  HeaderStat,
  HeaderStatRow,
  InfoField,
  InfoGrid,
  Section,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import {
  formatMoneyValueOrDash,
  formatQuantityValue,
} from "@/src/utils/formatCurrency";
import { formatLocalDate, formatShortCalendarDate, formatShortDate, formatShortDateTime } from "@/src/utils/formatDate";
import { hasPermission } from "@/src/utils/permissions";
import { toMexicoDayLocalDate } from "@/src/utils/mexicoTime";
import { RECEIPT_STATUS_CONFIG } from "@/src/features/receipts/constants/receiptStatus";
import { ReceiptDetailByIdDialog } from "@/src/features/purchase-order-receipts/components/ReceiptDetailByIdDialog";
import { StockMovementDetailByIdDialog } from "@/src/features/stock-movements/components/StockMovementDetailByIdDialog";
import {
  isPurchaseOrderBalanceClosed,
  isPurchaseOrderCancelled,
  isPurchaseOrderDetailBalanceClosable,
  isPurchaseOrderEditable,
  isPurchaseOrderFullyRejected,
  isPurchaseOrderUnconfirmed,
  purchaseOrderEditBlockedReason,
  purchaseOrderStatusEntry,
} from "../constants/purchaseOrderStatus";
import { confirmBlockedReason } from "../constants/purchaseOrderFaltantes";
import { usePendingRecordIds } from "@/src/hooks/usePendingRecordIds";
import { confirmPurchaseOrderMutationKey } from "../hooks/useConfirmPurchaseOrder";
import { deletePurchaseOrderMutationKey } from "../hooks/useDeletePurchaseOrder";
import { PurchaseOrderConfirmDialog } from "./PurchaseOrderConfirmDialog";
import { PurchaseOrderEditDialog } from "./PurchaseOrderEditDialog";
import { PurchaseOrderFaltantesNotice } from "./PurchaseOrderFaltantesNotice";
import { canSeeAmounts, formatIvaPercent } from "../utils/purchaseOrderFinance";
import {
  getPurchaseOrderProgress,
  progressBarClass,
  progressBarWidth,
  progressSuffix,
  progressValueText,
} from "../utils/purchaseOrderProgress";
import { VariantAttributesCaption } from "./VariantAttributesCaption";
import { usePurchaseOrder } from "../hooks/usePurchaseOrder";
import type { PurchaseOrderCriticalPathTarget } from "../interfaces/purchase-order-critical-path.interface";
import { PurchaseOrderCriticalPathDialog } from "./PurchaseOrderCriticalPathDialog";
import { PurchaseOrderPdfButton } from "./PurchaseOrderPdfButton";
import { PurchaseOrderCloseBalanceDialog } from "./PurchaseOrderCloseBalanceDialog";
import { tipoCompraLabel } from "../constants/purchaseOrderTipoCompra";
import type {
  DocumentoLigado,
  PurchaseOrderDetail,
  PurchaseOrderDetalle,
  PurchaseOrderReceipt,
} from "../interfaces/purchase-order.interface";
import {
  resolvePurchaseOrderBack,
  type PurchaseOrderBackParams,
} from "../constants/purchaseOrderDetailOrigins";
import { cleanText } from "@/src/utils/cleanText";
import { purchaseOrderTipoCambioLabel } from "../utils/purchaseOrderTipoCambio";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";

/** Campos financieros que consume {@link TotalsFooter}, recortados de la cabecera. */
type OrderTotals = Pick<
  PurchaseOrderDetail,
  | "subtotal"
  | "descuento"
  | "impuestos"
  | "total"
  | "flete"
  | "seguros"
  | "porcentaje_iva"
  | "total_iva"
  | "gran_total"
  | "a_cuenta"
>;

// Destino del "Volver": por defecto, el listado de órdenes de compra; un
// `?from=` conocido lo cambia a la vista que enlazó el detalle (ver
// `resolvePurchaseOrderBack` en `purchaseOrderDetailOrigins`).

// ── Visibilidad de importes ──────────────────────────────────────────────────
// `canSeeAmounts` (cabecera) y `formatIvaPercent` viven en
// `../utils/purchaseOrderFinance` porque los comparte el DIÁLOGO de detalle.

/**
 * ¿Los RENGLONES traen importes? Se evalúa aparte de `canSeeAmounts`: el filtro
 * del backend actúa sobre la cabecera y sobre el detalle por separado, así que
 * no se asume que uno implique el otro. `some` y no `detalles[0]`: un renglón
 * suelto sin precio no debe esconder la columna para todos los demás.
 */
const hasLineAmounts = (detalles: PurchaseOrderDetalle[]): boolean =>
  detalles.some((linea) => linea.precio !== undefined);

// ── Artículos de la orden ────────────────────────────────────────────────────

/**
 * Renglones de la orden.
 *
 * Es una tabla propia y NO `LineItemsTable` (el chrome que usa el diálogo): ese
 * contenedor acota el alto a `max-h-72` con scroll interno, que es lo correcto
 * dentro de un diálogo y lo contrario de lo que quiere una página — aquí los
 * renglones se leen de corrido.
 *
 * Las tres columnas de dinero (Precio, Descuento, Importe) se OMITEN por
 * completo cuando el detalle no las trae, en vez de pintar una columna de
 * guiones: el usuario sin visibilidad financiera no está viendo un dato vacío,
 * es que ese dato no es suyo.
 */
/**
 * La descripción de un renglón casi siempre repite "producto - color - talla";
 * en ese caso no se pinta (ya se lee arriba). Solo si dice algo más.
 */
const extraDescripcion = (linea: PurchaseOrderDetalle): string | null => {
  const descripcion = linea.descripcion?.trim();
  if (!descripcion) return null;
  // Solo letras y números: guiones, espacios o acentos de más no cuentan como dato.
  const norm = (value: string) =>
    value.normalize("NFD").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const nombre = linea.producto_nombre ?? "";
  const redundantes = [
    nombre,
    [nombre, linea.producto_variante_color, linea.producto_variante_talla].filter(Boolean).join(" - "),
  ].map(norm);
  return redundantes.includes(norm(descripcion)) ? null : descripcion;
};

const LineasTable = ({
  detalles,
  monedaCodigo,
}: {
  detalles: PurchaseOrderDetalle[];
  monedaCodigo: string;
}) => {
  if (detalles.length === 0) {
    return <EmptyLines>Esta orden no tiene artículos registrados.</EmptyLines>;
  }

  const showAmounts = hasLineAmounts(detalles);
  const showSku = hasLineCode(detalles);
  const money = (value: string | undefined) =>
    formatMoneyValueOrDash(value, monedaCodigo);

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
      <table className="min-w-full text-sm">
        <thead className="bg-slate-50 dark:bg-white/5">
          <tr className="text-slate-500 dark:text-slate-400">
            <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide">
              #
            </th>
            {showSku && (
              <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide">
                SKU
              </th>
            )}
            <th className="px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide">
              Producto
            </th>
            <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide">
              Cantidad
            </th>
            <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide">
              Piezas
            </th>
            {showAmounts && (
              <>
                <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide">
                  Precio
                </th>
                <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide">
                  Descuento
                </th>
                <th className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide">
                  Importe
                </th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {detalles.map((linea, index) => (
            <tr
              key={linea.id}
              className="border-t border-slate-100 dark:border-white/10 align-top hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
            >
              <td className="px-3 py-2 text-right tabular-nums text-slate-400 dark:text-slate-500">
                {index + 1}
              </td>
              {showSku && (
                <td className="px-3 py-2 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                  <SkuCode linea={linea} />
                </td>
              )}
              <td className="px-3 py-2 font-semibold text-slate-800 dark:text-white">
                {textOrDash(linea.producto_nombre)}
                <VariantAttributesCaption
                  color={linea.producto_variante_color}
                  talla={linea.producto_variante_talla}
                />
                {extraDescripcion(linea) && (
                  <p className="mt-0.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                    {extraDescripcion(linea)}
                  </p>
                )}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                {formatQuantityValue(linea.cantidad)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                {formatQuantityValue(linea.piezas)}
              </td>
              {showAmounts && (
                <>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {money(linea.precio)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {money(linea.descuento)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                    {money(linea.importe)}
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/**
 * Pie de totales de la orden, pegado a la tabla de artículos (como el total
 * de una factura) en vez de vivir en una tarjeta aparte: así el usuario lee
 * "tabla → total" de corrido, sin saltar a otra sección de la página.
 * `Gran total` es el único renglón con jerarquía propia (borde superior,
 * tamaño mayor, color de acento) porque es el número que más se escanea.
 */
/** `undefined`, vacío o 0: el cargo no aplica a esta orden. */
const isZeroAmount = (value: string | undefined) => !value || Number(value) === 0;

/**
 * Pie de totales de la orden, pegado a la tabla de artículos (como el total
 * de una factura). Los cargos opcionales en cero (descuento, flete, seguros,
 * a cuenta) no ocupan un renglón cada uno: se nombran juntos en una línea
 * tenue, así el pie solo crece cuando de verdad hay algo que leer.
 * `Gran total` es el único renglón con jerarquía propia.
 */
const TotalsFooter = ({
  data,
  money,
}: {
  data: OrderTotals;
  money: (value: string | undefined) => string;
}) => {
  const cargos = [
    { label: "Descuento", value: data.descuento },
    { label: "Flete", value: data.flete },
    { label: "Seguros", value: data.seguros },
    { label: "A cuenta", value: data.a_cuenta },
  ];
  const conMonto = cargos.filter((cargo) => !isZeroAmount(cargo.value));
  const enCero = cargos.filter((cargo) => isZeroAmount(cargo.value));
  const row = "flex items-center justify-between text-slate-500 dark:text-slate-400";

  return (
    <div className="mt-4 flex justify-end">
      <div className="w-full sm:w-80 space-y-1 text-sm">
        <div className={row}>
          <span>Subtotal</span>
          <span className="tabular-nums">{money(data.subtotal)}</span>
        </div>
        {conMonto.map((cargo) => (
          <div key={cargo.label} className={row}>
            <span>{cargo.label}</span>
            <span className="tabular-nums">{money(cargo.value)}</span>
          </div>
        ))}
        <div className={row}>
          <span>
            {data.porcentaje_iva !== undefined
              ? `Impuestos (IVA ${formatIvaPercent(data.porcentaje_iva)}%)`
              : "Impuestos"}
          </span>
          <span className="tabular-nums">{money(data.impuestos ?? data.total_iva)}</span>
        </div>
        <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
          <span>Total</span>
          <span className="tabular-nums font-medium">{money(data.total)}</span>
        </div>
        {enCero.length > 0 && (
          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            {enCero.map((cargo) => cargo.label).join(", ")} en {money("0")}
          </p>
        )}
        <div className="flex items-center justify-between pt-2 mt-1 border-t border-slate-200 dark:border-white/10">
          <span className="text-base font-bold text-slate-900 dark:text-white">
            Gran total
          </span>
          <span className="text-lg font-bold tabular-nums text-sky-600 dark:text-sky-400">
            {money(data.gran_total)}
          </span>
        </div>
      </div>
    </div>
  );
};

// ── Recepciones asociadas ────────────────────────────────────────────────────

/**
 * Resumen de UNA recepción generada contra la orden.
 *
 * Es un RESUMEN, no el detalle completo de la recepción: para eso está el
 * módulo de recepciones. `ubicacion_nombre` de los renglones no se pinta en
 * este resumen.
 */
const RecepcionCard = ({
  recepcion,
  proveedorOrden,
}: {
  recepcion: PurchaseOrderReceipt;
  /**
   * Proveedor de la OC: sirve para no repetirlo cuando coincide. `null` cuando
   * la orden no tiene proveedor —en ese caso `proveedorDistinto` solo depende
   * de que la recepción sí lo traiga.
   */
  proveedorOrden: string | null;
}) => {
  // Referencias documentales opcionales del proveedor.
  const referencias = [
    recepcion.remision ? `Remisión: ${recepcion.remision}` : null,
    recepcion.factura_referencia ? `Factura: ${recepcion.factura_referencia}` : null,
  ]
    .filter(Boolean)
    .join("  ·  ");

  // Solo se muestra el proveedor cuando difiere del de la orden: repetirlo en
  // cada tarjeta es ruido, y una discrepancia sí merece verse.
  const proveedorDistinto =
    recepcion.proveedor_nombre && recepcion.proveedor_nombre !== proveedorOrden;
  // Cerrada por defecto: una línea con lo esencial; el desglose, al abrirla.
  const [open, setOpen] = useState(false);
  const recepcionConSku = hasLineCode(recepcion.detalles);
  const piezasRecibidas = recepcion.detalles.reduce(
    (total, linea) => total + (Number(linea.cantidad_recibida) || 0),
    0,
  );

  return (
    <div className="rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="group w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-white/5 transition-colors cursor-pointer"
      >
        <span className="font-mono text-sm font-semibold text-slate-800 dark:text-white">
          {textOrDash(recepcion.folio)}
        </span>
        <StatusBadge status={recepcion.estatus_label} config={RECEIPT_STATUS_CONFIG} />
        <span className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
          {textOrDash(recepcion.almacen_nombre)}
        </span>
        <span className="ml-auto flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          <span>
            <span className="font-semibold text-slate-800 dark:text-white">
              {formatQuantityValue(piezasRecibidas)}
            </span>{" "}
            {piezasRecibidas === 1 ? "pieza" : "piezas"}
          </span>
          <span>{formatShortDate(recepcion.fecha_recepcion)}</span>
          <ChevronDownIcon
            className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open && (
      <div className="border-t border-slate-100 dark:border-white/10 px-4 py-3">
      <InfoGrid>
        <InfoField label="Sucursal">{textOrDash(recepcion.sucursal_nombre)}</InfoField>
        <InfoField label="Almacén">{textOrDash(recepcion.almacen_nombre)}</InfoField>
        {proveedorDistinto && (
          <InfoField label="Proveedor">
            {textOrDash(recepcion.proveedor_nombre)}
          </InfoField>
        )}
      </InfoGrid>

      {referencias && (
        <p className="mt-3 text-[11px] text-slate-400 dark:text-slate-500">
          {referencias}
        </p>
      )}

      {recepcion.detalles.length > 0 && (
        <div className="mt-3 overflow-x-auto rounded-lg border border-slate-100 dark:border-white/10">
          {/* SKU solo si algún renglón lo trae (materia prima no tiene). */}
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 dark:bg-white/5">
              <tr className="text-slate-500 dark:text-slate-400">
                {recepcionConSku && <th className="px-3 py-1.5 text-left font-semibold">SKU</th>}
                <th className="px-3 py-1.5 text-left font-semibold">Producto</th>
                <th className="px-3 py-1.5 text-left font-semibold">Lote / Serie</th>
                <th className="px-3 py-1.5 text-right font-semibold">Recibido</th>
              </tr>
            </thead>
            <tbody>
              {recepcion.detalles.map((linea) => (
                <tr
                  key={linea.id}
                  className="border-t border-slate-100 dark:border-white/10"
                >
                  {recepcionConSku && (
                    <td className="px-3 py-1.5 align-top">
                      <SkuCode linea={linea} />
                    </td>
                  )}
                  <td className="px-3 py-1.5 text-slate-700 dark:text-slate-200">
                    {textOrDash(linea.producto_nombre)}
                  </td>
                  <td className="px-3 py-1.5 text-slate-500 dark:text-slate-400">
                    {textOrDash(
                      [linea.lote, linea.serie].filter(Boolean).join(" / "),
                    )}
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums font-semibold text-slate-800 dark:text-white whitespace-nowrap">
                    {formatQuantityValue(linea.cantidad_recibida)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
      )}
    </div>
  );
};

// ── Documentos relacionados ──────────────────────────────────────────────────

/**
 * Timestamp para ordenar (desc, más reciente primero). `null` cuando el
 * documento no trae fecha real: esos van al fondo. Mismo criterio que
 * `docSortTime` en `PedidoDetailContent`.
 */
const docSortTime = (doc: DocumentoLigado): number | null => {
  if (!doc.fecha) return null;
  const time = new Date(doc.fecha).getTime();
  return Number.isNaN(time) ? null : time;
};

/**
 * Firma que exigen los diálogos de detalle abiertos por id desde el registro
 * `OC_CLICKABLE_DOC_TIPOS` — la misma que usa `CLICKABLE_DOC_TIPOS` del detalle
 * de pedido.
 */
type DocDetailDialog = React.ComponentType<{
  orderId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>;

/**
 * Tipos de documento de la OC que abren un diálogo de detalle al hacer clic.
 *
 * Es un registro PROPIO de la OC, no el `CLICKABLE_DOC_TIPOS` del pedido: aquel
 * mapea los tipos del grafo del pedido, otro dominio. Solo se listan los tipos
 * con un diálogo real hoy:
 *   - `recepcion` → `ReceiptDetailByIdDialog` (wrapper que le da la firma por id
 *     al diálogo de recepción de OC; el mismo diálogo que abre la versión modal
 *     de este detalle, `PurchaseOrderDetailDialog`).
 *   - `movimiento_inventario` → `StockMovementDetailByIdDialog` (firma idéntica,
 *     reutilizado tal cual del registro del pedido).
 *
 * `pedido` NO está aquí: navega a su página 360° en vez de abrir un modal (ver
 * `DocRow`). `solicitud_compra` y `factura_proveedor` se quedan como texto
 * plano: no existe un diálogo de detalle por id para ellos.
 */
const OC_CLICKABLE_DOC_TIPOS: Record<string, DocDetailDialog> = {
  recepcion: ReceiptDetailByIdDialog,
  movimiento_inventario: StockMovementDetailByIdDialog,
};

/**
 * Tipos cuyo `folio` NO es un folio real: el backend los declara con
 * `folio_field: None` y su `_folio_value` cae al PK del registro
 * (`str(fallback_id)`), así que pintarlo dejaría un id interno en la columna
 * Folio como si fuera un folio de negocio. Se muestran "—" en su lugar, igual
 * que `PedidoDetailContent` hace con `movimiento_inventario`. El `estatus` de
 * estos tipos ya llega `null` del backend, así que `textOrDash` lo resuelve
 * solo — aquí solo hay que tapar el folio.
 */
const DOC_TIPOS_SIN_FOLIO = new Set(["movimiento_inventario", "solicitud_compra"]);

/** Estilo compartido por los objetivos de clic (botón de diálogo y enlace a pedido). */
const DOC_LINK_CLASS =
  `group inline-flex items-center gap-1 font-semibold text-left ${ACTIONABLE_TEXT_CLASS}`;

/**
 * Una fila de documento. El `label` (columna Tipo) es el objetivo de clic:
 *   - tipo en `OC_CLICKABLE_DOC_TIPOS` → `<button>` que abre el diálogo por id;
 *   - tipo `pedido` → `<Link>` que navega a la ruta neutra `/orders/[id]`, con
 *     `?from=purchase-orders` para que su "Volver" regrese a esta orden (mismo
 *     destino que el enlace `pedido_vinculado` de Información general);
 *   - resto → texto plano.
 */
const DocRow = ({
  doc,
  onOpenDoc,
}: {
  doc: DocumentoLigado;
  onOpenDoc: (doc: { tipo: string; id: number }) => void;
}) => {
  // `Object.hasOwn` y no el indexado directo: `doc.tipo` viene del backend, y
  // `in`/`[tipo]` resolverían a una función heredada de `Object.prototype` si
  // el tipo fuera "constructor"/"toString"/… Mismo criterio que el pedido.
  const isDialogDoc = Object.hasOwn(OC_CLICKABLE_DOC_TIPOS, doc.tipo);
  const isPedido = doc.tipo === "pedido";
  // Ver `DOC_TIPOS_SIN_FOLIO`: para esos tipos `doc.folio` es el PK, no un
  // folio, así que se muestra "—".
  const folioCell = DOC_TIPOS_SIN_FOLIO.has(doc.tipo) ? "—" : textOrDash(doc.folio);

  const tipoCell = isDialogDoc ? (
    <button
      type="button"
      className={DOC_LINK_CLASS}
      title={`Ver detalle: ${doc.label}`}
      onClick={() => onOpenDoc({ tipo: doc.tipo, id: doc.id })}
    >
      {doc.label}
      <DocChevron />
    </button>
  ) : isPedido ? (
    <Link
      href={`/orders/${doc.id}?from=purchase-orders`}
      className={DOC_LINK_CLASS}
      title={`Ver detalle: ${doc.label}`}
    >
      {doc.label}
      <DocChevron />
    </Link>
  ) : (
    textOrDash(doc.label)
  );

  return (
    <tr className="border-t border-slate-100 dark:border-white/10 align-middle hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
      <td className="px-3 py-2 text-slate-700 dark:text-slate-200">{tipoCell}</td>
      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
        {folioCell}
      </td>
      <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
        {/* `formatLocalDate` y NO `formatShortDate`: `doc.fecha` puede ser una
            fecha-calendario ("2026-08-17", p. ej. la `fecha_emision` de una
            factura), y `formatShortDate` la parsea como medianoche UTC → un día
            antes en husos negativos. `formatLocalDate` respeta ambas formas. */}
        {formatLocalDate(doc.fecha)}
      </td>
      <td className="px-3 py-2">
        {doc.estatus?.trim() ? <DocEstatusBadge estatus={doc.estatus} /> : "—"}
      </td>
    </tr>
  );
};

/**
 * Documentos ligados a la orden. Las filas cuyo `tipo` tiene diálogo
 * (`OC_CLICKABLE_DOC_TIPOS`) o es `pedido` son clicables; el resto queda como
 * texto. El diálogo se monta una sola vez a nivel página (ver
 * `PurchaseOrderPageContent`), no por fila.
 */
const DocumentosTable = ({
  documentos,
  onOpenDoc,
}: {
  documentos: DocumentoLigado[];
  onOpenDoc: (doc: { tipo: string; id: number }) => void;
}) => {
  const ordenados = [...documentos].sort((a, b) => {
    const ta = docSortTime(a);
    const tb = docSortTime(b);
    if (ta === null && tb === null) return 0;
    if (ta === null) return 1;
    if (tb === null) return -1;
    return tb - ta;
  });

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
      <table className="min-w-full text-xs">
        <thead className="bg-slate-50 dark:bg-white/5">
          <tr className="text-slate-500 dark:text-slate-400">
            <th className="px-3 py-2 text-left font-semibold">Tipo</th>
            <th className="px-3 py-2 text-left font-semibold">Folio</th>
            <th className="px-3 py-2 text-left font-semibold">Fecha</th>
            <th className="px-3 py-2 text-left font-semibold">Estatus</th>
          </tr>
        </thead>
        <tbody>
          {ordenados.map((doc) => (
            <DocRow key={`${doc.tipo}-${doc.id}`} doc={doc} onOpenDoc={onOpenDoc} />
          ))}
        </tbody>
      </table>
    </div>
  );
};

// ── Componente principal ─────────────────────────────────────────────────────

interface PurchaseOrderPageContentProps {
  /** Id de la orden tal cual llega del segmento de ruta (string). */
  orderId: string;
  /** `?from=` crudo de la URL; se valida contra `PURCHASE_ORDER_DETAIL_ORIGINS`. */
  from?: string;
  /** Parámetros crudos del origen `supplier`; se validan uno por uno al resolver el "Volver". */
  backParams?: PurchaseOrderBackParams;
}

/**
 * Cuerpo de la PÁGINA de detalle de una orden de compra.
 *
 * NO confundir con `PurchaseOrderDetailDialog`, que es el DIÁLOGO: aquel se
 * abre por id desde la hoja "Documentos" del detalle de pedido y vive
 * dentro de un `MainDialog`; este se pinta a página completa, con secciones y
 * su propio "Volver". Ambos consumen el mismo `usePurchaseOrder` y coexisten
 * sin tocarse.
 *
 * En la cabecera van "Editar" y "Confirmar" (EC-1137: con el aviso de lo que
 * le falta para autorizarse, `faltantes_autorizar`), con las mismas reglas de
 * estatus y permiso que el menú del listado; "Ruta crítica" (con su propio
 * permiso de edición), "Cerrar saldo" y "Descargar PDF", que desde EC-855 vive
 * en el encabezado de cada detalle. Cancelar, eliminar y enviar correo siguen
 * solo en el menú del listado.
 */
/**
 * Pre-órdenes de las que salió la OC. Pre-órdenes (`C-PRODUCCION-OP`) no se
 * abre con el permiso de OC: sin acceso, `FolioLink` pinta la referencia como
 * texto.
 */
export function PurchaseOrderPreOrdenLinks({ ids }: { ids: readonly number[] }) {
  return ids.map((preOrdenId) => (
    <FolioLink
      key={preOrdenId}
      href={`/manufacturing/pre-orders/${preOrdenId}`}
      title="Ver pre-orden de producción"
      className="text-xs font-semibold"
      plainClassName="text-slate-600 dark:text-slate-300"
    >
      Pre-orden #{preOrdenId}
    </FolioLink>
  ));
}

export function PurchaseOrderPageContent({
  orderId,
  from,
  backParams,
}: PurchaseOrderPageContentProps) {
  const routeAccess = useRouteAccess();
  const back = resolvePurchaseOrderBack(from, backParams ?? {}, routeAccess);
  const numericId = Number(orderId);
  // `Number.isInteger` acota antes de consultar: el segmento de ruta es texto
  // libre, así que "1.5" o "abc" no deben llegar al backend como id.
  const isValidId = Number.isInteger(numericId) && numericId > 0;
  const { purchaseOrder, isLoading, isInitialError, isUnavailable, error } = usePurchaseOrder(
    numericId,
    isValidId,
  );

  // Documento abierto desde "Documentos relacionados" (`null` = cerrado). Un
  // solo estado para todos los tipos con diálogo; el componente se resuelve de
  // `OC_CLICKABLE_DOC_TIPOS` según `openDoc.tipo`. Declarado ANTES de los
  // returns tempranos para no romper el orden de hooks. El de `pedido` no pasa
  // por aquí: navega (ver `DocRow`).
  const [openDoc, setOpenDoc] = useState<{ tipo: string; id: number } | null>(
    null,
  );
  // Ruta crítica abierta (`null` = cerrada). Guarda la FOTO de folio y estatus
  // al abrir: un refetch del detalle con el diálogo abierto no le cambia el
  // modo de solo lectura a media captura. Antes de los returns tempranos.
  const [criticalPathTarget, setCriticalPathTarget] =
    useState<PurchaseOrderCriticalPathTarget | null>(null);
  // Cerrar saldo (EC-947): `open` aparte para que el diálogo se anime al
  // cerrar aunque la orden, ya Recibida, deje de ofrecer el botón.
  const [isCloseBalanceOpen, setIsCloseBalanceOpen] = useState(false);
  const { data: session } = useSession();
  const canCloseBalance = hasPermission("A-COMPRAS-OC", session?.user);
  // Mismos códigos que el menú del listado: `A-COMPRAS-OC` autoriza (confirmar,
  // cancelar, cerrar saldo) y `E-COMPRAS-OC` edita.
  const canConfirm = canCloseBalance;
  const canEdit = hasPermission("E-COMPRAS-OC", session?.user);
  // Confirmar (EC-1137). El "en vuelo" sale de la `MutationCache`, como en el
  // listado: se comparte con su menú y sobrevive a un remontaje. Eliminar
  // también bloquea, por el mismo cruce que en el listado.
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const confirmPendingIds = usePendingRecordIds(confirmPurchaseOrderMutationKey);
  const deletePendingIds = usePendingRecordIds(deletePurchaseOrderMutationKey);
  // Editar (EC-1137): el mismo diálogo del listado. `useDialogSession` toma
  // la orden al ABRIR y la conserva mientras se anima el cierre; su `id` es la
  // `key` del diálogo, así cada apertura monta un asistente nuevo, que relee
  // el detalle fresco al montarse.
  const [isEditOpen, setIsEditOpen] = useState(false);
  const editSession = useDialogSession(isEditOpen, purchaseOrder ?? null);
  // Confirmar: el nombre que muestra el diálogo es el de la orden al abrirlo,
  // no el del detalle vivo (un refetch le puede asignar folio a media pregunta).
  const confirmSession = useDialogSession(
    isConfirmOpen,
    purchaseOrder ? { id: purchaseOrder.id, label: purchaseOrder.folio ?? `#${purchaseOrder.id}` } : null,
  );

  // `Object.hasOwn` (no indexado directo) por el mismo motivo que `DocRow`:
  // `openDoc.tipo` viene de la URL de datos del backend.
  const OpenDocDialog =
    openDoc && Object.hasOwn(OC_CLICKABLE_DOC_TIPOS, openDoc.tipo)
      ? OC_CLICKABLE_DOC_TIPOS[openDoc.tipo]
      : null;

  const BackLink = (
    <Link
      href={back.href}
      className={BACK_BUTTON_CLASS}
    >
      <ArrowLeftIcon className={BACK_ARROW_CLASS} />
      <span className="text-sm font-medium">{back.label}</span>
    </Link>
  );

  // Los tres estados de fallo repiten el "Volver": sin él la página quedaría
  // sin salida salvo por el botón atrás del navegador.
  if (!isValidId) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <ErrorState
          title="Orden no válida"
          message="El identificador de la orden de compra no es válido."
        />
      </div>
    );
  }

  // Mismo skeleton que el `loading.tsx` de la ruta: la navegación pasa de él
  // al contenido sin un spinner intermedio.
  if (isLoading) {
    return <ProcurementRouteSkeleton variant="detail" backLink={<div>{BackLink}</div>} />;
  }

  // "No existe o no tienes acceso": el backend responde 404 y no 403, porque su
  // queryset acotado por tenant no distingue un id ajeno de uno inexistente. Es
  // definitivo: gana aunque haya datos en caché.
  if (isUnavailable) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <ErrorState
          title="La orden de compra no está disponible"
          message="Se eliminó o ya no tienes acceso a ella."
        />
      </div>
    );
  }

  // Error de pantalla completa SOLO si nunca hubo respuesta: un refetch
  // fallido con la orden cargada la conserva y avisa por toast.
  if (isInitialError || !purchaseOrder) {
    return (
      <div className="w-full space-y-6">
        <div>{BackLink}</div>
        <ErrorState
          title="No se pudo cargar la orden de compra"
          message={extractErrorMessage(
            error,
            "No existe, no tienes acceso a ella o falló la conexión.",
          )}
        />
      </div>
    );
  }

  const data = purchaseOrder;
  // Mismas reglas de estatus que el menú del listado.
  const showConfirm = canConfirm && isPurchaseOrderUnconfirmed(data.estatus);
  const showEdit = canEdit && isPurchaseOrderEditable(data.estatus);
  // Con recepciones el backend rechaza la edición (EC-1163).
  const editBlocked = showEdit ? purchaseOrderEditBlockedReason(data) : undefined;
  const editBlockedId = `oc-${data.id}-editar-bloqueado`;
  const isConfirmPending = confirmPendingIds.includes(data.id);
  const isDeletePending = deletePendingIds.includes(data.id);
  // Lo que el backend dice que falta para autorizarla (`undefined` = nada).
  const confirmBlocked = confirmBlockedReason(data);
  const faltantesNoticeId = `oc-${data.id}-faltantes`;
  const progress = getPurchaseOrderProgress(data);
  const showAmounts = canSeeAmounts(data);
  const tipoCambioLabel = purchaseOrderTipoCambioLabel(data);
  const money = (value: string | undefined) =>
    formatMoneyValueOrDash(value, data.moneda_codigo);

  return (
    // En oscuro, tarjetas opacas como la hoja del detalle de pedido
    // (`SheetSection`), no el translúcido del `Section` compartido.
    <div className="w-full space-y-4 dark:[&>section]:bg-zinc-900! dark:[&>section]:border-white/5! dark:[&>section]:shadow-none">
      {/* ── Barra superior con "Volver" ─────────────────────────────────── */}
      <div className="w-fit">{BackLink}</div>

      {/* ── 1. Cabecera ─────────────────────────────────────────────────── */}
      {/* Cabecera en fila, mismo patrón que la orden de bordado: identidad a
          la izquierda (`grow`: ocupa el espacio libre) y a la derecha solo lo que un usuario
          necesita SIN hacer scroll — incluido el Gran total, que antes vivía
          hasta el fondo de la página en su propia tarjeta ("Resumen
          financiero"). Al angostarse, los datos bajan a su propia línea. */}
      <section className="rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 px-5 py-3.5 md:px-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="grow min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              {/* El folio lo asigna el backend al crear; el respaldo cubre las
                  órdenes en borrador, que aún no lo tienen. */}
              <h1 className="text-[22px] font-medium text-slate-900 dark:text-white font-mono min-w-0 truncate">
                {data.folio || `Orden #${data.id}`}
              </h1>
              <StatusBadge
                status={String(data.estatus)}
                config={{
                  [data.estatus]: purchaseOrderStatusEntry(
                    data.estatus,
                    data.estatus_label,
                    data.saldo_cerrado,
                  ),
                }}
              />
              <PurchaseOrderPreOrdenLinks
                ids={data.pre_ordenes ?? (data.pre_orden_id ? [data.pre_orden_id] : [])}
              />
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 truncate">
              {textOrDash(data.proveedor_nombre)}
            </p>
          </div>

          {/* `start`: la barra de progreso de "Recibido" lo hace más alto que
              los demás datos; centrado, su etiqueta subiría respecto a ellos. */}
          <HeaderStatRow align="start">
            {/* Ambas son `DateField` ("yyyy-mm-dd"): `formatShortCalendarDate`
                da ese mismo día en cualquier zona; `formatShortDate` con la
                fecha pelada la leería en UTC y pintaría el día anterior. */}
            <HeaderStat label="Fecha de generación">
              {formatShortCalendarDate(data.fecha_oc)}
            </HeaderStat>
            <HeaderStat label="Fecha de vencimiento">
              {formatShortCalendarDate(data.fecha_vencimiento)}
            </HeaderStat>
            {/* `total_piezas` NO es un campo financiero: llega siempre, sin
                importar el rol, así que se pinta fuera de cualquier condición. */}
            <HeaderStat label="Total piezas" bold>
              {formatQuantityValue(data.total_piezas)}
            </HeaderStat>
            {/* Progreso del backend; sin los campos no se pinta (ver helper). */}
            {progress && (
              <HeaderStat label="Recibido">
                <span className="flex flex-col gap-1">
                  <span className="tabular-nums">
                    <span className="font-semibold">{formatQuantityValue(progress.recibidas)}</span> de{" "}
                    {formatQuantityValue(progress.solicitadas)} ·{" "}
                    <span
                      className={
                        progress.saldoCerrado
                          ? "font-semibold text-slate-600 dark:text-slate-300"
                          : progress.pct >= 100
                            ? "font-semibold text-emerald-600 dark:text-emerald-400"
                            : "font-semibold"
                      }
                    >
                      {progressSuffix(progress)}
                    </span>
                  </span>
                  <span
                    className="block h-1 w-24 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden"
                    role="progressbar"
                    aria-valuenow={progress.pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuetext={progressValueText(progress, formatQuantityValue)}
                    aria-label={`${progress.saldoCerrado ? "Saldo cerrado: recibido" : "Recibido"} ${progress.pct}%`}
                  >
                    <span
                      className={`block h-full rounded-full ${progressBarClass(progress.pct, progress.saldoCerrado)}`}
                      style={{ width: progressBarWidth(progress) }}
                    />
                  </span>
                </span>
              </HeaderStat>
            )}
            {showAmounts && (
              <HeaderStat label="Gran total" bold>
                <span className="text-sky-600 dark:text-sky-400">
                  {money(data.gran_total)}
                </span>
              </HeaderStat>
            )}
          </HeaderStatRow>

          {/* Acciones de la cabecera, alineadas a la derecha; al angostarse
              bajan juntas a su propia línea y `ml-auto` las mantiene a la
              derecha (en la misma línea no cambia nada: `grow` ya se llevó
              el espacio libre). */}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {/* Con recepciones: bloqueado pero enfocable, como "Confirmar" con
                faltantes; el motivo se lee debajo de la cabecera. */}
            {showEdit && (
              <Button
                variant="secondary"
                onClick={() => {
                  if (editBlocked === undefined) setIsEditOpen(true);
                }}
                aria-disabled={editBlocked !== undefined || undefined}
                title={editBlocked}
                aria-describedby={editBlocked ? editBlockedId : undefined}
                className="aria-disabled:opacity-60 aria-disabled:cursor-not-allowed!"
              >
                <EditIcon className="w-4 h-4" aria-hidden="true" />
                Editar
              </Button>
            )}
            {/* Con faltantes: BLOQUEADO pero enfocable (`aria-disabled`, como
                `DocumentActionWithDialog`), descrito por el aviso de abajo y
                sin efecto al hacer clic o pulsar Enter/Espacio. Sin el campo,
                como siempre (el 400 de `aceptar/` queda de respaldo). Con una
                confirmación o un borrado en vuelo, `disabled` como antes. */}
            {showConfirm && (
              <Button
                variant="primary"
                onClick={() => {
                  if (confirmBlocked === undefined) setIsConfirmOpen(true);
                }}
                disabled={isConfirmPending || isDeletePending}
                aria-disabled={confirmBlocked !== undefined || undefined}
                title={confirmBlocked}
                aria-describedby={confirmBlocked ? faltantesNoticeId : undefined}
                className="aria-disabled:opacity-60 aria-disabled:cursor-not-allowed!"
              >
                <CheckCircleIcon className="w-4 h-4" aria-hidden="true" />
                {isConfirmPending ? "Confirmando..." : "Confirmar"}
              </Button>
            )}
            {/* Solo con la orden ya confirmada (mismo criterio que el menú del
                listado); el diálogo decide si es de solo lectura (OC Cancelada
                o sin `E-COMPRAS-OC`). */}
            {!isPurchaseOrderUnconfirmed(data.estatus) && (
              <Button
                variant="secondary"
                onClick={() =>
                  setCriticalPathTarget({ ocId: data.id, folio: data.folio, estatus: data.estatus })
                }
              >
                <RouteIcon className="w-4 h-4" aria-hidden="true" />
                Ruta crítica
              </Button>
            )}
            {/* Parcialmente recibida, como en el menú del listado (EC-947), o
                Autorizada con todo lo recibido rechazado (EC-1163), que solo se
                distingue aquí. Con `A-COMPRAS-OC`. */}
            {canCloseBalance && isPurchaseOrderDetailBalanceClosable(data) && (
              <Button variant="secondary" onClick={() => setIsCloseBalanceOpen(true)}>
                <LockIcon className="w-4 h-4" aria-hidden="true" />
                Cerrar saldo
              </Button>
            )}
            {/* En los seis estatus (EC-855). */}
            <PurchaseOrderPdfButton order={data} />
          </div>
        </div>
        {editBlocked && (
          <p id={editBlockedId} className="mt-2 text-right text-xs text-slate-500 dark:text-slate-400">
            {editBlocked}
          </p>
        )}
      </section>

      {/* Lo que le falta para confirmarse (EC-1137): solo con faltantes. */}
      <PurchaseOrderFaltantesNotice
        id={faltantesNoticeId}
        order={data}
        canEdit={showEdit && editBlocked === undefined}
      />

      {/* ── 2. Artículos ─────────────────────────────────────────────────── */}
      {/* Elemento principal de la página: la tabla es lo primero que se lee
          después de la cabecera, con más tamaño de letra y aire que el resto
          del detalle. El resumen financiero se fusiona aquí como pie de
          totales (igual que el total de una factura), en vez de vivir en una
          tarjeta aparte más abajo. */}
      <Section title={`Artículos (${data.detalles.length})`}>
        <LineasTable detalles={data.detalles} monedaCodigo={data.moneda_codigo} />
        {/* La sección de totales se omite cuando el rol no tiene visibilidad
            financiera: pintarla llena de guiones sugeriría una orden sin
            importes, que es una lectura distinta (y falsa). */}
        {showAmounts && <TotalsFooter data={data} money={money} />}
      </Section>

      {/* ── 3. Detalles de la orden ─────────────────────────────────────── */}
      {/* Información general + Origen fusionadas en una sola tarjeta: son
          datos de referencia/auditoría (proveedor, tipo, empresa, quién la
          elaboró…), no lo primero que alguien busca al abrir la orden, así
          que bajan de prioridad visual y posicional frente a la tabla.
          Sin campo "Estatus": el badge ya está junto al folio de la cabecera
          y repetirlo en la misma pantalla no aporta. Mismo criterio que
          `PedidoDetailContent`. */}
      <Section title="Detalles de la orden">
        <InfoGrid>
          <InfoField label="Proveedor">
            {textOrDash(data.proveedor_nombre)}
          </InfoField>
          {/* `break-all` y no el corte por palabra por defecto: un correo no
              tiene espacios donde partir, así que en pantalla angosta se
              desbordaba de su columna o rompía en un punto arbitrario del
              dominio. */}
          <InfoField label="Correo del proveedor">
            <span className="break-all">{textOrDash(data.proveedor_correo)}</span>
          </InfoField>
          {/* `tipo` ("ODC") y `tipo_compra` son campos DISTINTOS del backend:
              el primero es el tipo de documento; el segundo, materia prima o
              producto terminado (decide la serie del folio). */}
          <InfoField label="Tipo">{textOrDash(data.tipo)}</InfoField>
          <InfoField label="Tipo de compra">
            {tipoCompraLabel(data.tipo_compra, data.tipo_compra_label)}
          </InfoField>
          <InfoField label="Referencia">{textOrDash(data.referencia)}</InfoField>
          <InfoField label="Pedidos">
            {/* TODOS los pedidos ligados (`pedidos_vinculados`), sin uno
                "principal" ni orden garantizado; no `pedido_vinculado`, que
                solo ve el FK legado. Cada folio enlaza a la ruta NEUTRA del
                detalle 360° (`/orders/[id]`, su regla en `routePermissions`
                se cumple con CUALQUIERA de varios códigos, entre ellos
                `R-COMPRAS-OC`); `from=purchase-orders` hace que su "Volver"
                regrese a este módulo y no a Mesa de Control, que un usuario
                solo-Compras no puede abrir. */}
            {data.pedidos_vinculados.length === 0 ? (
              "—"
            ) : (
              <ul className="space-y-0.5">
                {data.pedidos_vinculados.map((pedido) => (
                  <li key={pedido.id}>
                    <PedidoFolioLink
                      pedidoId={pedido.id}
                      folio={pedido.folio}
                      from="purchase-orders"
                      className="font-mono"
                    />
                  </li>
                ))}
              </ul>
            )}
          </InfoField>
          {/* Empresa / sucursal / usuario con el NOMBRE ya resuelto que el
              backend devuelve (`*_nombre`); los ids crudos no se pintan porque
              no le dicen nada al usuario. */}
          <InfoField label="Empresa">{textOrDash(data.empresa_nombre)}</InfoField>
          <InfoField label="Sucursal">{textOrDash(data.sucursal_nombre)}</InfoField>
          {/* Destino de lo que se reciba y a dónde envía el proveedor
              (EC-796): la dirección es la de la sucursal de la orden. */}
          <InfoField label="Almacén destino">{textOrDash(data.almacen_nombre)}</InfoField>
          <InfoField label="Dirección de entrega">
            {textOrDash(cleanText(data.sucursal_direccion))}
          </InfoField>
          <InfoField label="Teléfono de entrega">
            <span className="tabular-nums">
              {textOrDash(cleanText(data.sucursal_telefono))}
            </span>
          </InfoField>
          <InfoField label="Elaboró">{textOrDash(data.usuario_nombre)}</InfoField>
          {/* La moneda contextualiza TODOS los importes de la página, así que
              se muestra aunque los importes en sí no sean visibles. */}
          <InfoField label="Moneda">{textOrDash(data.moneda_codigo)}</InfoField>
          {/* Solo fuera de MXN (EC-1091). */}
          {tipoCambioLabel !== null && (
            <InfoField label="Tipo de cambio">
              <span className="tabular-nums">{tipoCambioLabel}</span>
            </InfoField>
          )}
          <InfoField label="Fecha de autorización">
            <span className="tabular-nums">
              {/* Datetime: su día de México, en cualquier zona (EC-936). */}
              {toMexicoDayLocalDate(data.fecha_autorizacion)?.toLocaleDateString("es-MX") ??
                formatLocalDate(data.fecha_autorizacion)}
            </span>
          </InfoField>
          {/* Bajó de la cabecera: el backend no expone forma de fijarla (solo
              el admin de Django), así que casi siempre llega vacía. La fecha
              de vencimiento vive SOLO en la cabecera. */}
          <InfoField label="Entrega estimada">
            <span className="tabular-nums">
              {formatLocalDate(data.fecha_entrega_estimada)}
            </span>
          </InfoField>
          <InfoField label="Observaciones" className="col-span-2 md:col-span-3">
            {textOrDash(data.observaciones)}
          </InfoField>
          {/* Solo en canceladas y si el backend manda el motivo (campo
              opcional: no está confirmado en todas las respuestas). */}
          {isPurchaseOrderCancelled(data.estatus) && data.motivo_cancelacion?.trim() && (
            <InfoField label="Motivo de cancelación" className="col-span-2 md:col-span-3">
              <span className="text-rose-700 dark:text-rose-400">
                {data.motivo_cancelacion}
              </span>
            </InfoField>
          )}
          {/* Saldo cerrado (EC-947): motivo y fecha del cierre. Quién lo cerró
              no: el backend solo manda su id (`cerrada_por`). */}
          {isPurchaseOrderBalanceClosed(data) && (
            <>
              <InfoField label="Motivo del cierre de saldo" className="col-span-2">
                <span className="whitespace-pre-line wrap-break-word">
                  {data.motivo_cierre?.trim() || "Sin motivo registrado."}
                </span>
              </InfoField>
              <InfoField label="Saldo cerrado el">{formatShortDateTime(data.fecha_cierre)}</InfoField>
            </>
          )}
          {/* Pedido cancelado (EC-951): el pedido de origen se canceló con la OC
              ya autorizada; se muestra en cualquier estatus. */}
          {data.pedido_cancelado === true && (
            <>
              <InfoField label="Pedido de origen" className="col-span-2">
                <span className="text-rose-700 dark:text-rose-400">
                  Cancelado. La orden no se canceló sola: compras decide si cancelarla o conservar el material.
                </span>
              </InfoField>
              <InfoField label="Pedido cancelado el">
                {formatShortDateTime(data.fecha_pedido_cancelado)}
              </InfoField>
            </>
          )}
        </InfoGrid>
      </Section>

      {/* ── 4. Recepciones asociadas ────────────────────────────────────── */}
      {data.recepciones.length > 0 && (
        <Section title={`Recepciones asociadas (${data.recepciones.length})`}>
          {/* Cada recepción ocupa una línea y se abre para ver lo recibido:
              con muchas, la sección sigue siendo corta. */}
          <div className="space-y-2">
            {data.recepciones.map((recepcion) => (
              <RecepcionCard
                key={recepcion.id}
                recepcion={recepcion}
                proveedorOrden={data.proveedor_nombre}
              />
            ))}
          </div>
        </Section>
      )}

      {/* ── 5. Documentos relacionados ──────────────────────────────────── */}
      {data.documentos.length > 0 && (
        <Section title={`Documentos relacionados (${data.documentos.length})`}>
          <DocumentosTable documentos={data.documentos} onOpenDoc={setOpenDoc} />
        </Section>
      )}

      {/* Detalle del documento abierto: se monta UNA sola vez a nivel página
          (no por fila), y cada diálogo trae su propio detalle por id. El
          componente se resuelve de `OC_CLICKABLE_DOC_TIPOS` según el tipo. */}
      {openDoc && OpenDocDialog && (
        <OpenDocDialog
          orderId={openDoc.id}
          open={true}
          onOpenChange={(open) => {
            if (!open) setOpenDoc(null);
          }}
        />
      )}

      <PurchaseOrderCriticalPathDialog
        target={criticalPathTarget}
        open={criticalPathTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCriticalPathTarget(null);
        }}
      />

      {/* Montado con la copia de la sesión: sigue en pantalla mientras se
          anima su cierre aunque la orden ya no ofrezca "Confirmar". */}
      {confirmSession.snapshot && (
        <PurchaseOrderConfirmDialog
          key={`confirm-${confirmSession.id}`}
          orderId={confirmSession.snapshot.id}
          orderLabel={confirmSession.snapshot.label}
          open={isConfirmOpen}
          onOpenChange={setIsConfirmOpen}
          isPending={confirmPendingIds.includes(confirmSession.snapshot.id)}
        />
      )}

      {/* Mismo diálogo que el listado: al guardar escribe estatus y faltantes
          del PUT en la caché e invalida `["purchase-orders"]`, que incluye
          este detalle. */}
      <PurchaseOrderEditDialog
        key={`edit-${editSession.id}`}
        open={isEditOpen}
        onOpenChange={setIsEditOpen}
        initialData={editSession.snapshot ?? undefined}
      />

      {canCloseBalance && (
        <PurchaseOrderCloseBalanceDialog
          order={data}
          nothingKept={isPurchaseOrderFullyRejected(data)}
          open={isCloseBalanceOpen}
          onOpenChange={setIsCloseBalanceOpen}
        />
      )}
    </div>
  );
}
