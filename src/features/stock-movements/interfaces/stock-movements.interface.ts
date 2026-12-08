/** Tipos de `MovimientoInventario.tipo_movimiento` (nucleo-erp, `TipoMovimiento`). */
export const STOCK_MOVEMENT_TIPOS = ["ENTRADA", "SALIDA", "AJUSTE", "TRANSFERENCIA"] as const;
export type StockMovementTipo = (typeof STOCK_MOVEMENT_TIPOS)[number];

/**
 * Fila ligera de `GET /inventarios/movimientos/?vista=lista` (EC-1038): un
 * movimiento del LEDGER (`MovimientoInventario`), no un evento de la bitácora.
 * Su `id` es el del ledger, el mismo que reciben `{id}/detalles/` y
 * `formal/{id}/detalles/`.
 *
 * - `almacen_*`: el del primer renglón que lo tenga, por lado; `null` si no hay.
 * - `origen_tipo` / `origen_folio`: el documento que originó el movimiento
 *   (`RECEPCION`, `PICKING`, `OP`, `PEDIDO`…); sin documento, un folio
 *   sintético (`AJ-<id>`, `DEV-<id>`, `MOV-<id>`) que también se puede buscar.
 * - `renglones`: número de renglones del movimiento.
 */
export interface StockMovement {
  id: number;
  tipo_movimiento: string;
  fecha_movimiento: string | null;
  usuario: number;
  usuario_nombre: string | null;
  sucursal: number;
  sucursal_nombre: string | null;
  almacen_origen: number | null;
  almacen_origen_nombre: string | null;
  almacen_destino: number | null;
  almacen_destino_nombre: string | null;
  origen_tipo: string;
  origen_folio: string;
  renglones: number;
}

/** Un renglón del `volumen` de `resumen/`: Σ|cantidad| de una unidad de medida. */
export interface StockMovementsVolumen {
  /** Clave de `unidad_medida` del producto; `null` = sin producto o sin unidad. */
  unidad: string | null;
  /** Decimal en texto (4 decimales). Nunca se suma entre unidades. */
  cantidad: string;
}

/**
 * Tarjetas de `GET /inventarios/movimientos/resumen/`: el backend las calcula
 * sobre TODO el conjunto con los mismos filtros y `search` del listado.
 */
export interface StockMovementsResumen {
  generado_en: string;
  total: number;
  /** Movimientos del día de México (el del backend, no el del navegador). */
  hoy: number;
  /** Movimientos de tipo AJUSTE. */
  ajustes: number;
  /** `(1 − ajustes/total) × 100` con 2 decimales, en texto; `"100.00"` sin movimientos. */
  precision: string;
  /** Por unidad, en el orden del backend (las sin unidad al final). */
  volumen: StockMovementsVolumen[];
}

/** `GET /inventarios/movimientos/filtros/`: lo presente en los movimientos visibles. */
export interface StockMovementsFiltros {
  tipos: string[];
  usuarios: { id: number; nombre: string | null }[];
  almacenes: { id: number; nombre: string | null }[];
  /** Sucursales presentes, ordenadas por nombre (nucleo-erp#1753). */
  sucursales: { id: number; nombre: string | null }[];
}

export interface StockMovementDetailItem {
  delta: string;
  producto_id: number;
  ubicacion_id: number | null;
  cantidad_after: string;
  cantidad_before: string;
  producto_variante_id: number | null;
  producto_nombre: string;
  ubicacion_nombre: string | null;
}

/**
 * Detalle de un movimiento, en la forma que pinta su diálogo. Se arma desde
 * `GET /inventarios/movimientos/formal/{id}/detalles/` (`getStockMovementDetail`).
 */
export interface StockMovementDetail {
  id: number;
  tipo_movimiento: string;
  fecha: string;
  usuario: number;
  usuario_nombre: string;
  almacen_id: number;
  almacen_nombre: string;
  sucursal_id: number;
  sucursal_nombre: string;
  empresa_id: number;
  empresa_nombre: string;
  detalle_count: number;
  detalle: StockMovementDetailItem[];
}
