import type {
  PurchaseOrder,
  PurchaseOrderReceipt,
} from "@/src/features/purchase-orders/interfaces/purchase-order.interface";
import {
  createEmptySupplierInvoiceForm,
  type SupplierInvoiceFormValues,
} from "../schemas/supplier-invoice.schema";
import { ocFolioLabel } from "./supplierInvoiceLabels";

/**
 * Paso 1 ("Documento") del alta de factura de proveedor: la orden de compra y,
 * de ella, la recepción que la factura cubre.
 */
export interface SupplierInvoiceDocumento {
  oc: PurchaseOrder | null;
  recepcion: PurchaseOrderReceipt | null;
}

export const EMPTY_SUPPLIER_INVOICE_DOCUMENTO: SupplierInvoiceDocumento = {
  oc: null,
  recepcion: null,
};

/**
 * Elige la OC. Cambiarla VACÍA la recepción: pertenece a la anterior y el
 * backend rechazaría el alta completa. Re-confirmar la MISMA orden no cambia
 * nada (el selector siembra su selección tentativa con la actual).
 */
export const withOc = (
  documento: SupplierInvoiceDocumento,
  oc: PurchaseOrder,
): SupplierInvoiceDocumento =>
  documento.oc?.id === oc.id ? documento : { oc, recepcion: null };

/** Elige la recepción de la OC ya elegida. */
export const withRecepcion = (
  documento: SupplierInvoiceDocumento,
  recepcion: PurchaseOrderReceipt,
): SupplierInvoiceDocumento =>
  documento.recepcion?.id === recepcion.id ? documento : { ...documento, recepcion };

/** Del Paso 1 al 2 se pasa con la OC y su recepción elegidas. */
export const canContinueFromDocumentStep = (
  documento: SupplierInvoiceDocumento,
): documento is { oc: PurchaseOrder; recepcion: PurchaseOrderReceipt } =>
  documento.oc !== null && documento.recepcion !== null;

/**
 * Valores iniciales del Paso 2 a partir del documento: proveedor, moneda y
 * sucursal se DERIVAN de la OC y no se capturan (la factura es del proveedor de
 * la orden, en su moneda; dejarlos editables permitiría facturar una OC a
 * nombre de otro proveedor, algo que el backend no valida).
 *
 * La tasa de IVA se siembra con el `porcentaje_iva` de la OC SOLO si llega Y es
 * mayor a cero. Si no llega es porque el backend elimina los financieros para
 * roles sin visibilidad. Si llega en `0.00` no se puede distinguir una compra
 * exenta de una OC que nunca capturó la tasa (`porcentaje_iva` tiene
 * `default=0.00` en el modelo, y en datos reales las OC lo traen así): sembrar
 * ese cero facturaría sin impuesto sin que nadie lo decidiera. En ambos casos
 * queda vacía y el usuario captura la tasa —incluido un 0 explícito—.
 *
 * `tipo_cambio` NO se siembra con el de la OC: enviado, contaría como capturado y
 * el backend dejaría de tomar el del DOF. La vista lo ofrece como referencia.
 */
export const supplierInvoiceFormFromDocumento = (
  oc: PurchaseOrder,
  recepcion: PurchaseOrderReceipt,
): SupplierInvoiceFormValues => {
  const tasaOc = oc.porcentaje_iva !== undefined ? Number(oc.porcentaje_iva) : NaN;
  const siembraTasa = Number.isFinite(tasaOc) && tasaOc > 0;
  return {
    ...createEmptySupplierInvoiceForm(),
    oc: oc.id,
    // Misma etiqueta que el listado, el detalle y el selector de CxP.
    oc_folio: ocFolioLabel({ oc: oc.id, oc_folio: oc.folio }),
    // `proveedor` es `SET_NULL` en la OC aunque el tipo lo declare `number`.
    proveedor: oc.proveedor || 0,
    proveedor_nombre: oc.proveedor_nombre ?? "",
    moneda: oc.moneda || 0,
    moneda_codigo: oc.moneda_codigo ?? "",
    sucursal: oc.sucursal || 0,
    sucursal_nombre: oc.sucursal_nombre ?? "",
    tasa_iva: siembraTasa ? tasaOc.toFixed(2) : "",
    recepcion: recepcion.id,
    recepcion_folio: recepcion.folio,
  };
};
