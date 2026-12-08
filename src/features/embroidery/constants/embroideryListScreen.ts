import { ScissorsIcon } from "@/src/components/Icons";
import type { WorkOrderListScreen } from "@/src/features/work-order-avances/components/WorkOrderServerList";
import { workOrderListTables } from "@/src/features/work-order-avances/constants/workOrderListTable";
import { exportDate, exportNum } from "@/src/utils/listExport";
import { getEmbroideryOrderColumns } from "../components/EmbroideryOrderColumns";
import type { EmbroideryOrderListRow } from "../interfaces/embroidery.interface";
import { getEmbroideryOrdersPage } from "../services/actions";
import { EMBROIDERY_COVERAGE_CONFIG, embroideryStatusEntry } from "./embroideryStatus";
import { EMBROIDERY_LIST_CONFIG, EMBROIDERY_ORDERS_KEY } from "./embroideryListConfig";

export const EMBROIDERY_LIST_SCREEN: WorkOrderListScreen<EmbroideryOrderListRow> = {
  config: EMBROIDERY_LIST_CONFIG,
  tables: workOrderListTables(EMBROIDERY_LIST_CONFIG),
  section: "ob",
  queryKey: EMBROIDERY_ORDERS_KEY,
  fetchPage: getEmbroideryOrdersPage,
  getColumns: getEmbroideryOrderColumns,
  statusOption: (code) => {
    const entry = embroideryStatusEntry(Number(code));
    return { value: code, label: entry.label ?? code, dotClassName: entry.dot };
  },
  exportColumns: [
    { header: "Folio", weight: 1.2, text: (r) => r.folio_bordado },
    { header: "Estatus", weight: 1, text: (r) => embroideryStatusEntry(r.estatus_bordado, r.estatus_bordado_display).label ?? "" },
    { header: "Pedido", weight: 1, text: (r) => r.pedido_folio ?? "" },
    { header: "Centro", weight: 1.2, text: (r) => r.proveedor_nombre ?? "Interno" },
    { header: "Fecha pedido", weight: 0.9, text: (r) => exportDate(r.fecha_pedido) },
    { header: "Vence", weight: 0.9, text: (r) => exportDate(r.fecha_vence) },
    { header: "Cantidad", weight: 0.7, text: (r) => String(exportNum(r.resumen_avance?.cantidad_programada)) },
    { header: "Avance %", weight: 0.7, text: (r) => String(Math.round(exportNum(r.resumen_avance?.porcentaje_avance))) },
    { header: "Alta", weight: 0.9, text: (r) => exportDate(r.fecha_inicio) },
    { header: "Líneas", weight: 0.6, text: (r) => String(r.num_partidas) },
    { header: "Cobertura", weight: 0.9, text: (r) => EMBROIDERY_COVERAGE_CONFIG[String(r.cobertura_completa)]?.label ?? "" },
    { header: "Observaciones", weight: 1.6, text: (r) => r.observaciones ?? "" },
  ],
  stats: { icon: ScissorsIcon, piezasLabel: "Piezas por bordar" },
  texts: {
    subject: "órdenes de bordado",
    exportTitle: "Órdenes de Bordado",
    fileName: "ordenes-bordado",
    searchPlaceholder: "Buscar folio, pedido, centro, operador u observaciones...",
    emptyMessage: "No hay órdenes de bordado registradas.",
    errorTitle: "Error al cargar las órdenes de bordado",
  },
};
