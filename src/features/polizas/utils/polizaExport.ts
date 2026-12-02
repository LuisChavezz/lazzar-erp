import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { PolizaListRow } from "../interfaces/poliza.interface";
import {
  getPolizaCuadre,
  getPolizaLabel,
  getPolizaOrigen,
  getResponsableLabel,
} from "./polizaLabels";

/** Columnas de la exportación (Excel y PDF) del listado de pólizas. Sin moneda: la póliza no tiene. */
export const POLIZA_EXPORT_COLUMNS: ListExportColumn<PolizaListRow>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha) },
  { header: "Tipo de origen", weight: 1.1, text: (r) => getPolizaOrigen(r).tipo },
  { header: "Origen", weight: 1.2, text: (r) => getPolizaOrigen(r).label },
  { header: "Estatus", weight: 0.9, text: (r) => r.estatus },
  { header: "Póliza", weight: 1, text: getPolizaLabel },
  { header: "Cuadre", weight: 0.9, text: getPolizaCuadre },
  { header: "Tipo", weight: 0.7, text: (r) => r.tipo },
  { header: "Concepto", weight: 2, text: (r) => r.concepto ?? "" },
  { header: "Responsable", weight: 1.3, text: getResponsableLabel },
  { header: "Sucursal", weight: 1, text: (r) => r.sucursal_nombre },
  { header: "Cargos", weight: 0.9, text: (r) => exportAmount(r.total_cargos) },
  { header: "Abonos", weight: 0.9, text: (r) => exportAmount(r.total_abonos) },
];
