import {
  parseSupplierId,
  readSupplierPurchaseOrderHistoryFilters,
  supplierDetailHref,
  toSupplierPurchaseOrderHistoryQuery,
  type SupplierPurchaseOrderHistoryFilters,
} from "@/src/features/suppliers/utils/supplierPurchaseOrderHistoryFilters";
import { supplierInvoicesHref } from "@/src/features/supplier-invoices/utils/supplierInvoicesListQuery";
import {
  readReceiptsListParam,
  RECEIPTS_LIST_PARAM,
  RECEIPTS_LIST_PATH,
  receiptsListHref,
} from "@/src/features/receipts/utils/receiptsListQuery";
import type { useRouteAccess } from "@/src/hooks/useRouteAccess";

/**
 * Orígenes válidos del detalle de una orden de compra
 * (`/procurement/purchase-orders/[id]?from=<origen>`), mismo patrón que
 * `pedidoDetailOrigins` del detalle de pedido.
 *
 * Cada llave nombra el listado que enlazó al detalle y decide a dónde vuelve su
 * "Volver" (`resolvePurchaseOrderBack`). Sin `from` o con uno desconocido se
 * vuelve al listado de órdenes de compra. Nunca se navega a una URL tomada de
 * la query: solo a destinos fijos o armados con primitivos validados.
 */
export const PURCHASE_ORDER_DETAIL_ORIGINS = [
  "purchase-order-receipts",
  "receipts",
  "supplier",
  "supplier-invoices",
] as const;

export type PurchaseOrderDetailOrigin = (typeof PURCHASE_ORDER_DETAIL_ORIGINS)[number];

/**
 * Estrecha el `?from=` crudo de la URL. Compara contra el arreglo (no contra
 * las llaves de un objeto), así que `constructor`/`toString` no pasan.
 */
export function isPurchaseOrderDetailOrigin(
  value: string | undefined,
): value is PurchaseOrderDetailOrigin {
  return (
    value !== undefined &&
    (PURCHASE_ORDER_DETAIL_ORIGINS as readonly string[]).includes(value)
  );
}

/**
 * Contexto del origen `supplier`: el proveedor cuyo historial enlazó la OC y
 * los filtros/página con que se estaba viendo, para que el "Volver" regrese
 * exactamente a esa vista.
 */
export interface SupplierOriginContext {
  proveedor: number;
  filters: SupplierPurchaseOrderHistoryFilters;
}

/**
 * Contexto del origen `supplier-invoices`: el proveedor cuyas facturas se
 * estaban listando, para que el "Volver" regrese con él ya elegido (el listado
 * lo lee de `?proveedor=`).
 */
export interface SupplierInvoicesOriginContext {
  proveedor: number;
}

/**
 * Contexto del origen `receipts` (Recepciones de WMS, EC-1124): la vista de
 * Recepciones de la que se llegó, ya validada con `readReceiptsListParam`.
 */
export interface ReceiptsOriginContext {
  listQuery: string;
}

/**
 * Llaves de la query del detalle que alimentan el "Volver" de los orígenes
 * `supplier` y `supplier-invoices` (además de `from`; este último solo usa
 * `proveedor`), y `lista`, la vista de Recepciones de WMS del origen
 * `receipts`. La página de servidor las lee y las pasa CRUDAS;
 * `resolvePurchaseOrderBack` las valida una por una.
 */
export const SUPPLIER_ORIGIN_QUERY_KEYS = [
  "proveedor",
  "estatus",
  "fecha_inicio",
  "fecha_final",
  "page",
  RECEIPTS_LIST_PARAM,
] as const;

export type PurchaseOrderBackParams = Partial<
  Record<(typeof SUPPLIER_ORIGIN_QUERY_KEYS)[number], string>
>;

/**
 * URL del detalle de una OC. `from` tipado con `PurchaseOrderDetailOrigin`: un
 * origen mal escrito no compila, en vez de caer en silencio al "Volver" por
 * defecto (misma intención que `PedidoFolioLink` con `PedidoDetailOrigin`). Los
 * orígenes `supplier`, `supplier-invoices` y `receipts` EXIGEN su contexto.
 */
export function purchaseOrderDetailHref(
  id: number,
  from?: Exclude<PurchaseOrderDetailOrigin, "supplier" | "supplier-invoices" | "receipts">,
): string;
export function purchaseOrderDetailHref(
  id: number,
  from: "receipts",
  context: ReceiptsOriginContext,
): string;
export function purchaseOrderDetailHref(
  id: number,
  from: "supplier",
  context: SupplierOriginContext,
): string;
export function purchaseOrderDetailHref(
  id: number,
  from: "supplier-invoices",
  context: SupplierInvoicesOriginContext,
): string;
export function purchaseOrderDetailHref(
  id: number,
  from?: PurchaseOrderDetailOrigin,
  context?: SupplierOriginContext | SupplierInvoicesOriginContext | ReceiptsOriginContext,
): string {
  const base = `/procurement/purchase-orders/${id}`;
  if (!from) return base;
  if (from === "receipts" && context && "listQuery" in context) {
    const query = new URLSearchParams({ from });
    if (context.listQuery) query.set(RECEIPTS_LIST_PARAM, context.listQuery);
    return `${base}?${query.toString()}`;
  }
  if ((from === "supplier" || from === "supplier-invoices") && context && "proveedor" in context) {
    const query = new URLSearchParams({ from, proveedor: String(context.proveedor) });
    if ("filters" in context) {
      toSupplierPurchaseOrderHistoryQuery(context.filters).forEach((value, key) =>
        query.set(key, value),
      );
    }
    return `${base}?${query.toString()}`;
  }
  return `${base}?from=${from}`;
}

// ── "Volver" ─────────────────────────────────────────────────────────────────
// La flecha la pinta el icono del enlace, por eso el label no la lleva.

export interface PurchaseOrderBackTarget {
  href: string;
  label: string;
}

const DEFAULT_BACK: PurchaseOrderBackTarget = {
  href: "/procurement/purchase-orders",
  label: "Volver a Órdenes de Compra",
};

/**
 * Destino de cada origen. Los estáticos son un objeto fijo; `supplier` es una
 * función que reconstruye `/procurement/suppliers/{id}?…` SOLO con primitivos
 * validados uno por uno (los mismos validadores que la página del proveedor):
 * un filtro inválido se descarta y un id de proveedor inválido cae al default.
 */
const BACK_TARGETS: Record<
  PurchaseOrderDetailOrigin,
  PurchaseOrderBackTarget | ((params: PurchaseOrderBackParams) => PurchaseOrderBackTarget)
> = {
  "purchase-order-receipts": {
    href: "/procurement/purchase-order-receipts",
    label: "Volver a Recepciones",
  },
  // Recepciones de WMS (EC-1124), con la vista de SU `?lista=`, validada con las
  // definiciones de sus tablas. No es `purchase-order-receipts`: esa es la de
  // Compras y exige `R-COMPRAS-RECEP`.
  receipts: (params) => ({
    href: receiptsListHref(readReceiptsListParam(params[RECEIPTS_LIST_PARAM])),
    label: "Volver a Recepciones",
  }),
  "supplier-invoices": (params) => {
    // Mismo validador que el origen `supplier`: un id inválido se descarta y se
    // vuelve al listado sin proveedor elegido.
    const supplierId = parseSupplierId(params.proveedor);
    return {
      href: supplierInvoicesHref(supplierId),
      label: "Volver a Facturas de Proveedor",
    };
  },
  supplier: (params) => {
    const supplierId = parseSupplierId(params.proveedor);
    if (supplierId === null) return DEFAULT_BACK;
    const filters = readSupplierPurchaseOrderHistoryFilters(
      (key) => params[key as keyof PurchaseOrderBackParams],
    );
    return { href: supplierDetailHref(supplierId, filters), label: "Volver al Proveedor" };
  },
};

/** Lo que el "Volver" necesita de `useRouteAccess`. */
export type BackRouteAccess = Pick<ReturnType<typeof useRouteAccess>, "isPending" | "canOpen">;

/**
 * Resuelve el "Volver" a partir del `?from=` crudo y sus parámetros crudos.
 * `receipts` (Recepciones de WMS) pasa por la misma regla que el proxy, como en
 * el detalle de pedido: sin acceso a `/wms/receipts` se vuelve al listado de
 * OC. Mientras la sesión carga (`isPending`) se conserva ese destino en vez de
 * caer al default antes de saber los permisos.
 */
export const resolvePurchaseOrderBack = (
  from: string | undefined,
  params: PurchaseOrderBackParams,
  access: BackRouteAccess,
): PurchaseOrderBackTarget => {
  if (!isPurchaseOrderDetailOrigin(from)) return DEFAULT_BACK;
  if (from === "receipts" && !access.isPending && !access.canOpen(RECEIPTS_LIST_PATH)) {
    return DEFAULT_BACK;
  }
  const target = BACK_TARGETS[from];
  return typeof target === "function" ? target(params) : target;
};
