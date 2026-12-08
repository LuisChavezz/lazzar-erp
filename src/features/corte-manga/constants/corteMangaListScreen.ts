import { SliceIcon } from "@/src/components/Icons";
import type { WorkOrderListScreen } from "@/src/features/work-order-avances/components/WorkOrderServerList";
import { workOrderListTables } from "@/src/features/work-order-avances/constants/workOrderListTable";
import { exportDate, exportNum } from "@/src/utils/listExport";
import { getCorteMangaOrderColumns } from "../components/CorteMangaOrderColumns";
import type { CorteMangaOrderListRow } from "../interfaces/corte-manga-order.interface";
import { getCorteMangaOrdersPage } from "../services/actions";
import { corteMangaStatusEntry } from "./corteMangaOrderStatus";
import { CORTE_MANGA_LIST_CONFIG, CORTE_MANGA_ORDERS_KEY } from "./corteMangaListConfig";

export const CORTE_MANGA_LIST_SCREEN: WorkOrderListScreen<CorteMangaOrderListRow> = {
  config: CORTE_MANGA_LIST_CONFIG,
  tables: workOrderListTables(CORTE_MANGA_LIST_CONFIG),
  section: "ocm",
  queryKey: CORTE_MANGA_ORDERS_KEY,
  fetchPage: getCorteMangaOrdersPage,
  getColumns: getCorteMangaOrderColumns,
  statusOption: (code) => {
    const entry = corteMangaStatusEntry(Number(code));
    return { value: code, label: entry.label ?? code, dotClassName: entry.dot };
  },
  exportColumns: [
    { header: "Folio", weight: 1.2, text: (r) => r.folio_ocm },
    { header: "Estatus", weight: 1, text: (r) => corteMangaStatusEntry(r.estatus_corte, r.estatus_corte_display).label ?? "" },
    { header: "Pedido", weight: 1, text: (r) => r.pedido_folio ?? "" },
    { header: "Fecha pedido", weight: 0.9, text: (r) => exportDate(r.fecha_pedido) },
    { header: "Vence", weight: 0.9, text: (r) => exportDate(r.fecha_vence) },
    { header: "Cantidad", weight: 0.7, text: (r) => String(exportNum(r.resumen_avance?.cantidad_programada)) },
    { header: "Avance %", weight: 0.7, text: (r) => String(Math.round(exportNum(r.resumen_avance?.porcentaje_avance))) },
    { header: "Líneas", weight: 0.6, text: (r) => String(r.num_partidas) },
    { header: "Sucursal", weight: 1, text: (r) => r.sucursal_nombre ?? "" },
    { header: "Operador", weight: 1.2, text: (r) => r.usuario_nombre ?? "" },
    { header: "Alta", weight: 0.9, text: (r) => exportDate(r.fecha_inicio) },
    { header: "Observaciones", weight: 1.6, text: (r) => r.observaciones ?? "" },
  ],
  stats: { icon: SliceIcon, piezasLabel: "Piezas por cortar" },
  texts: {
    subject: "órdenes de corte de manga",
    exportTitle: "Órdenes de Corte de Manga",
    fileName: "ordenes-corte-manga",
    searchPlaceholder: "Buscar folio, pedido, sucursal, operador u observaciones...",
    emptyMessage: "No hay órdenes de corte de manga registradas.",
    errorTitle: "Error al cargar las órdenes de corte de manga",
  },
};
