/**
 * `GET /produccion/<sección>/resumen/` (EC-1046): conteo por estatus de un
 * listado de Producción, con el mismo alcance y permiso de lectura que el
 * listado. Trae TODOS los estatus del modelo, en su orden y con cero si no hay
 * órdenes, más cualquier valor fuera del catálogo que exista en los datos (con
 * `estatus_display: null`). Las agrupaciones de negocio (activas, completadas,
 * alertas) las arma el cliente: `utils/manufacturingDashboardMetrics.ts`.
 */
export interface OrderStatusSummaryEntry {
  estatus: number;
  estatus_display: string | null;
  ordenes: number;
  /** Piezas programadas; en la OP, la `cantidad_total` del listado. */
  cantidad_programada: number;
  /** Solo OB, OR y OCM: renglones. */
  partidas?: number;
  /** Solo OB, OR y OCM: pedidos distintos. */
  pedidos?: number;
}

export interface OrderStatusSummary {
  total: {
    ordenes: number;
    cantidad_programada: number;
    partidas?: number;
    pedidos?: number;
  };
  por_estatus: OrderStatusSummaryEntry[];
}

/** Secciones con `resumen/` que pinta el dashboard, y su listado en el backend. */
export type OrderSummarySection = "op" | "ob" | "or" | "ocm";
