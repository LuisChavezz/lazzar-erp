import { COBRO_REFERENCIA_LABELS } from "../constants/collectionStatus";
import type { Cobro, CobroDetalle } from "../interfaces/collection.interface";

/** Texto del cliente: su nombre resuelto, o `Cliente #N` si llega vacío. */
export const getClienteLabel = (cobro: Pick<Cobro, "cliente" | "cliente_nombre">): string =>
  cobro.cliente_nombre || `Cliente #${cobro.cliente}`;

/** Texto de `referencia` (un enum): su etiqueta o, si no se conoce, el valor crudo. */
export const getReferenciaLabel = (cobro: Pick<Cobro, "referencia">): string =>
  COBRO_REFERENCIA_LABELS[cobro.referencia] ?? cobro.referencia ?? "";

/**
 * Factura de una línea: su folio, o `CxC #N` si no tiene. La misma regla en la
 * tabla, la búsqueda, la exportación, el detalle y el PDF.
 */
export const getLineaFacturaLabel = (linea: Pick<CobroDetalle, "cxc" | "factura_folio">): string =>
  linea.factura_folio?.trim() || `CxC #${linea.cxc}`;

/**
 * Las líneas del cobro por su `id`: el backend no fija el orden de
 * `cobro_detalles` (puede cambiar entre lecturas). Todo lo que las muestra o las
 * reenvía usa este orden: un PATCH las vuelve a crear en el que reciba. No toca
 * el arreglo recibido.
 */
export const sortCobroLineas = (lineas: readonly CobroDetalle[]): CobroDetalle[] =>
  [...lineas].sort((a, b) => a.id - b.id);

/** Una factura del cobro. */
export interface CobroFactura {
  cxc: number;
  /** Ver `getLineaFacturaLabel`. */
  label: string;
  /** Id de la factura para enlazarla; `null` si no trae folio o id. */
  facturaId: number | null;
}

/**
 * Facturas del cobro, una por CxC distinta (un borrador puede repetir una CxC; una
 * factura tiene como máximo UNA CxC, `uq_cxc_factura`), en el orden de
 * `sortCobroLineas`: la primera es la que muestra la tabla y el resto, su "+N".
 * Vacío si el cobro no tiene líneas.
 */
export const getCobroFacturas = (cobro: Pick<Cobro, "cobro_detalles">): CobroFactura[] => {
  const facturas = new Map<number, CobroFactura>();
  for (const linea of sortCobroLineas(cobro.cobro_detalles)) {
    if (facturas.has(linea.cxc)) continue;
    facturas.set(linea.cxc, {
      cxc: linea.cxc,
      label: getLineaFacturaLabel(linea),
      facturaId: linea.factura_folio?.trim() ? (linea.factura_id ?? null) : null,
    });
  }
  return Array.from(facturas.values());
};

/** Todas las facturas del cobro en un texto, para la búsqueda y la exportación. */
export const getCobroFacturasText = (cobro: Pick<Cobro, "cobro_detalles">): string =>
  getCobroFacturas(cobro)
    .map((factura) => factura.label)
    .join(", ");
