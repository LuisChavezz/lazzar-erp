"use client";

import { DocumentPdfButton } from "@/src/components/DocumentPdfButton";
import type { SupplierReturn } from "../interfaces/supplier-return.interface";
import { generateSupplierReturnPdfBlob } from "../services/pdf/supplierReturnPdfBlob";
import { supplierReturnPdfDescriptor } from "../utils/supplierReturnPdf";
import { supplierReturnPdfSource } from "../utils/supplierReturnPdfSource";

/**
 * "Descargar PDF" de una devolución a proveedor (EC-976), junto al título de
 * `SupplierReturnDetailDialog` (listado y bitácora). Lo ve quien puede leer el
 * detalle (`R-WMS-RECEPCIONES`), no solo quien puede cancelarla.
 */
export function SupplierReturnPdfButton({
  supplierReturn,
  showAmounts,
  amountsResolved,
}: {
  supplierReturn: Pick<
    SupplierReturn,
    "id" | "folio" | "estatus" | "motivo_cancelacion" | "fecha_cancelacion" | "cancelado_por_nombre"
  >;
  /** El usuario ve importes de compras: sin él, el PDF no los imprime (EC-1087). */
  showAmounts: boolean;
  /**
   * La bandera de importes ya llegó (o falló: entonces sin importes). Mientras
   * no, el botón espera: un PDF descargado antes saldría sin importes para
   * quien sí puede verlos (EC-1087).
   */
  amountsResolved: boolean;
}) {
  return (
    <DocumentPdfButton
      descriptor={supplierReturnPdfDescriptor(supplierReturn)}
      source={supplierReturnPdfSource({
        returnId: supplierReturn.id,
        render: (detail, company) => generateSupplierReturnPdfBlob(detail, company, showAmounts),
      })}
      compact
      waitingFor={amountsResolved ? undefined : "Cargando los permisos de importes…"}
    />
  );
}
