import type { Pago, PagoDetalle } from "../interfaces/payment.interface";

/** Identificador del pago: no tiene folio en el backend, así que es su `#id`. */
export const getPagoLabel = (pago: Pick<Pago, "id">): string => `#${pago.id}`;

/** Texto del proveedor: su nombre resuelto, o `Proveedor #N` si llega vacío. */
export const getProveedorLabel = (pago: Pick<Pago, "proveedor" | "proveedor_nombre">): string =>
  pago.proveedor_nombre || `Proveedor #${pago.proveedor}`;

/**
 * Factura de proveedor de una línea: su folio, o `CxP #N` si no tiene. La misma
 * regla en la tabla, la exportación, el detalle y el PDF.
 */
export const getLineaFacturaLabel = (
  linea: Pick<PagoDetalle, "cxp" | "factura_proveedor_folio">,
): string => linea.factura_proveedor_folio?.trim() || `CxP #${linea.cxp}`;

/**
 * Las líneas del pago por su `id`: el backend no fija el orden de
 * `pago_detalles` (puede cambiar entre lecturas). La tabla, la exportación, el
 * detalle y el PDF usan este mismo orden. No toca el arreglo recibido.
 */
export const sortPagoLineas = (lineas: readonly PagoDetalle[]): PagoDetalle[] =>
  [...lineas].sort((a, b) => a.id - b.id);

/**
 * Facturas de proveedor del pago, una por CxP distinta: una factura tiene como
 * máximo UNA CxP (`uq_cxp_factura_proveedor`) y la línea no trae el id de la
 * factura. Van en el orden de `sortPagoLineas`: la primera es la que muestra la
 * tabla y el resto, su "+N". Vacío si el pago no tiene líneas.
 */
export const getPagoFacturaLabels = (pago: Pick<Pago, "pago_detalles">): string[] => {
  const labels = new Map<number, string>();
  for (const linea of sortPagoLineas(pago.pago_detalles)) {
    if (!labels.has(linea.cxp)) labels.set(linea.cxp, getLineaFacturaLabel(linea));
  }
  return Array.from(labels.values());
};
