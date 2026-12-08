import { RulerIcon } from "@/src/components/Icons";
import type { WorkOrderListScreen } from "@/src/features/work-order-avances/components/WorkOrderServerList";
import { workOrderListTables } from "@/src/features/work-order-avances/constants/workOrderListTable";
import { exportDate, exportNum } from "@/src/utils/listExport";
import { getReflectiveOrderColumns } from "../components/ReflectiveOrderColumns";
import type { ReflectiveOrderListRow } from "../interfaces/reflective-order.interface";
import { getReflectiveOrdersPage } from "../services/actions";
import { REFLECTIVE_ORDER_COVERAGE_CONFIG, reflectiveStatusEntry } from "./reflectiveOrderStatus";
import { REFLECTIVE_LIST_CONFIG, REFLECTIVE_ORDERS_KEY } from "./reflectiveListConfig";

export const REFLECTIVE_LIST_SCREEN: WorkOrderListScreen<ReflectiveOrderListRow> = {
  config: REFLECTIVE_LIST_CONFIG,
  tables: workOrderListTables(REFLECTIVE_LIST_CONFIG),
  section: "or",
  queryKey: REFLECTIVE_ORDERS_KEY,
  fetchPage: getReflectiveOrdersPage,
  getColumns: getReflectiveOrderColumns,
  statusOption: (code) => {
    const entry = reflectiveStatusEntry(Number(code));
    return { value: code, label: entry.label ?? code, dotClassName: entry.dot };
  },
  exportColumns: [
    { header: "Folio", weight: 1.2, text: (r) => r.folio_reflejante },
    { header: "Estatus", weight: 1, text: (r) => reflectiveStatusEntry(r.estatus_reflejante, r.estatus_reflejante_display).label ?? "" },
    { header: "Pedido", weight: 1, text: (r) => r.pedido_folio ?? "" },
    { header: "Fecha pedido", weight: 0.9, text: (r) => exportDate(r.fecha_pedido) },
    { header: "Vence", weight: 0.9, text: (r) => exportDate(r.fecha_vence) },
    { header: "Cantidad", weight: 0.7, text: (r) => String(exportNum(r.resumen_avance?.cantidad_programada)) },
    { header: "Avance %", weight: 0.7, text: (r) => String(Math.round(exportNum(r.resumen_avance?.porcentaje_avance))) },
    { header: "Líneas", weight: 0.6, text: (r) => String(r.num_partidas) },
    { header: "Cobertura", weight: 0.9, text: (r) => REFLECTIVE_ORDER_COVERAGE_CONFIG[String(r.cobertura_completa)]?.label ?? "" },
    { header: "Operador", weight: 1.2, text: (r) => r.usuario_nombre ?? "" },
    { header: "Alta", weight: 0.9, text: (r) => exportDate(r.fecha_inicio) },
    { header: "Observaciones", weight: 1.6, text: (r) => r.observaciones ?? "" },
  ],
  stats: { icon: RulerIcon, piezasLabel: "Piezas por aplicar" },
  texts: {
    subject: "órdenes de reflejante",
    exportTitle: "Órdenes de Reflejante",
    fileName: "ordenes-reflejante",
    searchPlaceholder: "Buscar folio, pedido, sucursal, operador u observaciones...",
    emptyMessage: "No hay órdenes de reflejante registradas.",
    errorTitle: "Error al cargar las órdenes de reflejante",
  },
};
