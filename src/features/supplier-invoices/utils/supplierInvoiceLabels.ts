import type {
  FacturaProveedor,
  FacturaProveedorBase,
  FacturaProveedorDetalle,
  FacturaProveedorRegistro,
} from "../interfaces/supplier-invoice.interface";

/** Texto de la OC de una factura de maquila, que no tiene OC (EC-912). */
export const SIN_OC_LABEL = "Sin OC (maquila)";

/**
 * Texto de la OC de una factura: su folio, o `OC #id` mientras la OC está en
 * Borrador (`oc_folio` llega `null` hasta que se le asigna folio). La factura
 * de maquila que nace al recibir una SM no tiene OC (`oc: null`): se nombra
 * por su SM, "Maquila · SM-00022" (`salida_maquila_folio`, EC-919), o
 * `SIN_OC_LABEL` si no llegó.
 */
export const ocFolioLabel = (
  factura: Pick<FacturaProveedor, "oc" | "oc_folio"> & Partial<Pick<FacturaProveedor, "salida_maquila_folio">>,
): string => {
  if (factura.oc != null) return factura.oc_folio || `OC #${factura.oc}`;
  const sm = factura.salida_maquila_folio?.trim();
  return sm ? `Maquila · ${sm}` : SIN_OC_LABEL;
};

/** Documento con que se relaciona la factura en la primera columna del listado (EC-1010). */
export type SupplierInvoiceRelatedDocument =
  /** La OC; `linkable` si tiene folio (sin él puede ser de otra empresa, #1518). */
  | { kind: "oc"; id: number; label: string; linkable: boolean }
  /** La SM de la factura de maquila: sin página propia, siempre texto. */
  | { kind: "sm"; label: string }
  /** Ni OC ni SM (no debería pasar: la API exige una de las dos). */
  | { kind: "none"; label: string };

/**
 * El documento más cercano a la factura: su OC o, en la de maquila (sin OC),
 * su SM. La OC sin folio se nombra `OC #id` y no enlaza: el backend la deja sin
 * folio cuando es de otra empresa, igual que la factura de la CxP.
 */
export const supplierInvoiceRelatedDocument = (
  factura: Pick<FacturaProveedorBase, "oc" | "oc_folio" | "salida_maquila" | "salida_maquila_folio">,
): SupplierInvoiceRelatedDocument => {
  if (factura.oc != null) {
    const folio = factura.oc_folio?.trim();
    return { kind: "oc", id: factura.oc, label: folio || `OC #${factura.oc}`, linkable: !!folio };
  }
  if (factura.salida_maquila != null) {
    return {
      kind: "sm",
      label: factura.salida_maquila_folio?.trim() || `SM #${factura.salida_maquila}`,
    };
  }
  return { kind: "none", label: SIN_OC_LABEL };
};

/**
 * ¿Se puede pedir el documento fusionado (`pdf-fusionado/`)? Hace falta el PDF
 * del proveedor (sin él el backend da 400). Desde nucleo-erp #1233 funciona
 * también sin OC: la factura de maquila lleva la portada de su SM.
 */
export const canDownloadMergedPdf = (factura: Pick<FacturaProveedor, "tiene_pdf_adjunto">): boolean =>
  factura.tiene_pdf_adjunto;

/**
 * Qué junta el documento fusionado, para botones y avisos: "OC + RC + factura",
 * o "SM + RC + factura" en la de maquila (mismo prefijo que el archivo del
 * backend).
 */
export const mergedPdfLabel = (
  factura: Pick<FacturaProveedor, "oc"> & Partial<Pick<FacturaProveedor, "salida_maquila">>,
): string =>
  factura.oc != null ? "OC + RC + factura" : factura.salida_maquila != null ? "SM + RC + factura" : "RC + factura";

/**
 * Cuántas partidas tiene la factura de un diálogo: las del detalle si ya
 * llegó, o `num_partidas` de la fila ligera con que se abrió (EC-1015). `null`
 * si no se sabe todavía (`?factura=` de una factura que el listado no trae,
 * antes de que llegue su detalle).
 */
export const supplierInvoicePartidasCount = (
  factura: Pick<FacturaProveedorRegistro, "factura_proveedor_detalles" | "num_partidas">,
): number | null => factura.factura_proveedor_detalles?.length ?? factura.num_partidas ?? null;

/** ¿Factura de maquila de una SM? (nace al recibirla en WMS, EC-912). */
export const isFacturaMaquila = (factura: Partial<Pick<FacturaProveedor, "salida_maquila">>): boolean =>
  factura.salida_maquila != null;

/**
 * Qué se facturó en un renglón: el nombre del producto, o la `descripcion` del
 * renglón de maquila sin producto (SM de OB/OR, nucleo-erp #1242). Nunca
 * "#null".
 */
export const facturaLineaProducto = (
  linea: Pick<FacturaProveedorDetalle, "producto" | "producto_nombre" | "descripcion">,
): string =>
  linea.producto_nombre?.trim() ||
  linea.descripcion?.trim() ||
  (linea.producto != null ? `Producto #${linea.producto}` : "—");

/** "#12 / #34": renglón de la OC y de la recepción; "—" en el que falte (maquila sin OC). */
export const facturaLineaReferencias = (
  linea: Pick<FacturaProveedorDetalle, "oc_detalle" | "recepcion_detalle">,
): string =>
  [linea.oc_detalle, linea.recepcion_detalle].map((id) => (id != null ? `#${id}` : "—")).join(" / ");
