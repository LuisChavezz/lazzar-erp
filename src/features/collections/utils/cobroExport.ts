import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { Cobro } from "../interfaces/collection.interface";
import { getClienteLabel, getCobroFacturasText, getReferenciaLabel } from "./cobroLabels";
import { getCobroRepStateLabel } from "./cobroRepState";
import { cobroLabel, resolveCobroMoneda } from "./collection.utils";

/** Columnas de la exportación (Excel y PDF) del listado de cobros. */
export const COLLECTION_EXPORT_COLUMNS: ListExportColumn<Cobro>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha_cobro) },
  { header: "Facturas", weight: 1.5, text: getCobroFacturasText },
  { header: "Estatus", weight: 0.8, text: (r) => r.estatus },
  { header: "Cobro", weight: 0.9, text: cobroLabel },
  { header: "REP", weight: 1, text: getCobroRepStateLabel },
  { header: "Cliente", weight: 1.6, text: getClienteLabel },
  { header: "Sucursal", weight: 1, text: (r) => r.sucursal_nombre ?? "" },
  { header: "Cuenta", weight: 1.1, text: (r) => r.cuenta_bancaria_alias ?? "" },
  { header: "Método", weight: 1, text: (r) => r.metodo_pago },
  { header: "Referencia", weight: 1, text: getReferenciaLabel },
  { header: "Referencia de operación", weight: 1.4, text: (r) => r.referencia_operacion ?? "" },
  { header: "Total", weight: 0.9, text: (r) => exportAmount(r.total_cobrado) },
  { header: "Moneda", weight: 0.6, text: (r) => resolveCobroMoneda(r) ?? "" },
];
