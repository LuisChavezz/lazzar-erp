/**
 * Documento PDF de una recepción (desde OC o desde OP), sobre la plantilla base
 * `DocumentPdfLayout` (EC-855/EC-856): el marco (empresa activa, folio, fecha,
 * marca de cancelado, pie paginado) es el de todos los documentos; aquí solo va
 * el cuerpo.
 *
 * ─── CONTENIDO ───────────────────────────────────────────────────────────────
 * Lo que muestran los diálogos de detalle (`ReceiptDetailShell`): estatus,
 * origen con el folio de la OC o de la OP (EC-879), proveedor, almacén,
 * sucursal, remisión, factura de referencia, observaciones y los productos
 * recibidos con su SKU (o código de producto), talla y cantidad.
 *
 * - Del proveedor va solo el nombre, como en el PDF de la OC. Una recepción
 *   desde OP no tiene proveedor: sale "—".
 * - La columna de talla solo aparece si algún renglón trae el dato.
 * - Sin lote ni serie: el backend solo manda el id de sus FK, no un código
 *   legible, y un id impreso se leería como el número de lote. Vuelven cuando
 *   el backend exponga el código.
 * - Una recepción no tiene importes ni moneda: no hay nada que ocultar por rol.
 */
import { View } from "@react-pdf/renderer";
import { receiptFacturas, type ReceiptDetail, type ReceiptDetailLine } from "@/src/features/receipts/interfaces/receipt.interface";
import { receiptOrigin, receiptPdfDescriptor } from "@/src/features/receipts/utils/receiptPdf";
import {
  formatCantidadRecibida,
  totalCantidadRecibida,
} from "@/src/features/receipts/utils/receiptQuantities";
import { formatLocalDate } from "@/src/utils/formatDate";
import { formatSku, hasLineCode, isProscaiCodeRedundant } from "@/src/utils/sku";
import { EMPTY_VALUE, textOrDash } from "@/src/utils/textOrDash";
import {
  DocumentPdfLayout,
  PdfCardRow,
  PdfCellCaption,
  PdfCellText,
  PdfInfoCard,
  PdfLineItemsTable,
  PdfNotes,
  PdfTotals,
  type PdfColumn,
} from "./shared/DocumentPdfLayout";
import type { PdfCompany } from "./shared/documentPdfModel";

type ReceiptPdfDocumentProps = {
  receipt: ReceiptDetail;
  company: PdfCompany | null;
};

/** Identificador del renglón, con la regla de `SkuCode`: SKU, o el código del producto. */
const lineCode = (linea: ReceiptDetailLine): string => {
  const sku = linea.producto_variante_sku?.trim();
  if (sku) return formatSku(sku);
  const codigo = linea.producto_codigo?.trim();
  return codigo ? `Cód. ${codigo}` : EMPTY_VALUE;
};

export const ReceiptPdfDocument = ({ receipt, company }: ReceiptPdfDocumentProps) => {
  const detalles = receipt.detalles ?? [];
  const origin = receiptOrigin(receipt);
  const originText = `${origin.label} ${origin.folio ?? EMPTY_VALUE}`;
  const totalRecibido = totalCantidadRecibida(detalles);

  const columns: PdfColumn<ReceiptDetailLine>[] = [
    ...(hasLineCode(detalles)
      ? [
          {
            id: "sku",
            header: "SKU",
            flex: 2,
            cell: (linea: ReceiptDetailLine) => {
              // Igual que `SkuCode`: sin el Proscai si el SKU ya empieza con él (EC-1054).
              const proscai = isProscaiCodeRedundant(linea.producto_variante_sku, linea.producto_cod_proscai)
                ? undefined
                : linea.producto_cod_proscai?.trim();
              return (
                <View>
                  <PdfCellText>{lineCode(linea)}</PdfCellText>
                  {proscai ? <PdfCellCaption>{`Proscai ${proscai}`}</PdfCellCaption> : null}
                </View>
              );
            },
          },
        ]
      : []),
    {
      id: "producto",
      header: "Producto",
      flex: 4,
      bold: true,
      cell: (linea) => textOrDash(linea.producto_nombre),
    },
    ...(detalles.some((linea) => linea.producto_variante_talla?.trim())
      ? [
          {
            id: "talla",
            header: "Talla",
            flex: 1,
            cell: (linea: ReceiptDetailLine) => textOrDash(linea.producto_variante_talla),
          },
        ]
      : []),
    {
      id: "cantidad",
      header: "Recibido",
      flex: 1.3,
      align: "right",
      bold: true,
      cell: (linea) => formatCantidadRecibida(linea.cantidad_recibida),
    },
  ];

  return (
    <DocumentPdfLayout
      company={company}
      descriptor={receiptPdfDescriptor(receipt)}
      title="Recepción"
      subtitle={originText}
      date={{ label: "Fecha de recepción", value: formatLocalDate(receipt.fecha_recepcion) }}
      footerDetail={originText}
    >
      <PdfCardRow>
        <PdfInfoCard
          title="DATOS DE LA RECEPCIÓN"
          items={[
            { label: "Estatus", value: textOrDash(receipt.estatus_label) },
            { label: "Origen", value: origin.label },
            { label: "Folio de origen", value: origin.folio ?? EMPTY_VALUE },
            // Una SM de OP regresa como recepción de su OP: la SM va aparte
            // (en "SM" ya es el folio de origen). EC-919.
            ...(origin.salidaMaquila && origin.folio !== origin.salidaMaquila
              ? [{ label: "Salida a maquila", value: origin.salidaMaquila }]
              : []),
            { label: "Remisión", value: textOrDash(receipt.remision) },
            { label: "Factura de referencia", value: textOrDash(receiptFacturas(receipt).join(", ")) },
          ]}
        />
        <PdfInfoCard
          title="PROVEEDOR Y ENTREGA"
          items={[
            { label: "Proveedor", value: textOrDash(receipt.proveedor_nombre) },
            { label: "Almacén", value: textOrDash(receipt.almacen_nombre) },
            { label: "Sucursal", value: textOrDash(receipt.sucursal_nombre) },
          ]}
        />
      </PdfCardRow>

      <PdfLineItemsTable
        title="PRODUCTOS RECIBIDOS"
        rows={detalles}
        columns={columns}
        emptyMessage="Esta recepción no tiene líneas de detalle."
      />

      <PdfTotals
        rows={[
          { label: "Productos", value: detalles.length.toLocaleString("es-MX") },
          { label: "Piezas recibidas", value: formatCantidadRecibida(String(totalRecibido)), emphasis: true },
        ]}
      />

      <PdfNotes text={receipt.observaciones} />
    </DocumentPdfLayout>
  );
};
