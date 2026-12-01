import type { NotaCredito } from "../interfaces/credit-note.interface";

/** Texto de la nota: su folio, o `#id` si no tiene (el backend NO lo autogenera). */
export const getNotaLabel = (nota: Pick<NotaCredito, "id" | "folio">): string =>
  nota.folio || `#${nota.id}`;

/** Texto del cliente: su nombre resuelto, o `Cliente #N` si llega vacío. */
export const getClienteLabel = (
  nota: Pick<NotaCredito, "cliente" | "cliente_nombre">,
): string => nota.cliente_nombre || `Cliente #${nota.cliente}`;

/** Texto de la factura: su folio, o `Factura #N` si llega vacío. */
export const getFacturaLabel = (
  nota: Pick<NotaCredito, "factura" | "factura_folio">,
): string => nota.factura_folio || `Factura #${nota.factura}`;
