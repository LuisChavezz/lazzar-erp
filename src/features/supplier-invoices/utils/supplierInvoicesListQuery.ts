import { parsePositiveId } from "@/src/utils/parsePositiveId";

/**
 * Parámetro de la URL del listado que abre el detalle de una factura: lo ponen
 * la CxP y el detalle de la SM (EC-919). No es un filtro: no viaja al backend.
 */
export const SUPPLIER_INVOICE_OPEN_PARAM = "factura";

/**
 * Factura cuyo detalle se abre al entrar, de `?factura=`. Entero positivo o
 * `null`: un valor inválido se trata como ausente. Desde EC-1010 basta por sí
 * sola: el detalle se lee por id (`useSupplierInvoiceDialogRecord`), así que no
 * depende de que el listado filtrado traiga la factura.
 */
export const parseSupplierInvoicesFactura = (value: string | string[] | null | undefined): number | null =>
  parsePositiveId(value);

/**
 * La query del navegador sin `?factura=`, para no reabrir el detalle al
 * recargar después de cerrarlo. Conserva todo lo demás (los filtros). `""` si
 * no queda nada.
 */
export const withoutSupplierInvoiceOpenParam = (search: string): string => {
  const query = new URLSearchParams(search);
  query.delete(SUPPLIER_INVOICE_OPEN_PARAM);
  const next = query.toString();
  return next ? `?${next}` : "";
};

/**
 * URL del listado de facturas de proveedor con sus filtros de servidor (los
 * nombres de `SUPPLIER_INVOICES_TABLE`): el proveedor y, opcionalmente, la SM
 * (`salida_maquila`) y la factura a abrir. La usan la CxP, el detalle de la SM
 * y el "Volver" del detalle de OC.
 */
export const supplierInvoicesHref = (
  proveedorId: number | null,
  { salidaMaquilaId = null, facturaId = null }: { salidaMaquilaId?: number | null; facturaId?: number | null } = {},
): string => {
  const params = new URLSearchParams();
  if (proveedorId !== null) params.set("proveedor", String(proveedorId));
  if (salidaMaquilaId !== null) params.set("salida_maquila", String(salidaMaquilaId));
  if (facturaId !== null) params.set(SUPPLIER_INVOICE_OPEN_PARAM, String(facturaId));
  const query = params.toString();
  return query ? `/finance/supplier-invoices?${query}` : "/finance/supplier-invoices";
};
