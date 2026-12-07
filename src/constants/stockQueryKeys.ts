/**
 * Prefijos de las llaves de TanStack Query que leen existencias o movimientos
 * de inventario. Viven aquí, fuera de los módulos, porque los usan a la vez las
 * consultas de varios módulos (stock, movimientos, pipeline, pedidos) y
 * `invalidateStockQueries` (`features/stock`): así ningún módulo importa de
 * otro solo por una llave. Cada consulta arma su llave con su prefijo y sus
 * filtros detrás, y se invalidan por prefijo.
 */

/**
 * Existencias por almacén: la tabla y el resumen de la pantalla de stock
 * (`useStockPorAlmacenTable`, `useStockPorAlmacenResumen`) y el chequeo del
 * formulario de movimientos (`useStockMovementForm`).
 */
export const STOCK_ITEMS_QUERY_KEY = ["stock-items"] as const;

/** Reporte de existencias (`useStockReport`). */
export const STOCK_REPORT_QUERY_KEY = ["stock-report"] as const;

/** Reporte de movimientos (`useStockMovementReport`). */
export const STOCK_MOVEMENT_REPORT_QUERY_KEY = ["stock-movement-report"] as const;

/** Auxiliar de movimientos, kardex de una variante (`useMovementLedger`). */
export const MOVEMENT_LEDGER_QUERY_KEY = ["movement-ledger"] as const;

/**
 * Movimientos de inventario: prefijo de la lista, `resumen/` y `filtros/`
 * (`useStockMovementsTable`, `useStockMovementsResumen`, `useStockMovementsFiltros`).
 */
export const STOCK_MOVEMENTS_QUERY_KEY = ["stockMovements"] as const;

/** Detalle de un movimiento (`useStockMovementDetail`). */
export const STOCK_MOVEMENT_DETAIL_QUERY_KEY = ["stock-movement-detail"] as const;

/** Pipeline de existencias, producción y compras (`useInventoryPipeline`). */
export const INVENTORY_PIPELINE_QUERY_KEY = ["inventory-pipeline"] as const;

/**
 * "Programar pedido" (`usePedidoProgramarContexto`): trae el stock disponible
 * de cada talla del pedido, así que se relee con el resto de las existencias.
 */
export const PEDIDO_PROGRAMAR_QUERY_KEY = ["pedido-programar"] as const;

/**
 * Stock digital por SKU (`useDigitalStockTable`, `useDigitalStockDetail`, EC-977):
 * existencia ALM-00, comprometido y entradas, así que se relee con el resto.
 */
export const STOCK_DIGITAL_QUERY_KEY = ["stock-digital"] as const;
