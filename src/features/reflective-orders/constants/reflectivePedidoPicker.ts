/** Por qué un pedido ya elegido dejó de poderse elegir para una OR (`elegible: false`). */
export const REFLECTIVE_PEDIDO_INELEGIBLE =
  "Ya no se puede elegir: no le queda saldo programado a Reflejante, está retenido o fue cancelado.";

/**
 * Qué pedidos ofrece el selector: la regla de
 * `GET /produccion/orden-reflejante/onboarding/pedidos/`, la MISMA que bordado
 * y corte de manga (EC-1095): programados por Mesa de Control a Reflejante,
 * con al menos una talla marcada para reflejante y con piezas sin orden. Las
 * muestras sin SKU no cuentan. Frases sueltas para que la ayuda y el estado
 * vacío armen cada uno su texto.
 */
export const REFLECTIVE_REQUISITO_PROGRAMADO =
  "Solo aparecen pedidos que Mesa de Control programó a Reflejante y que tienen piezas pendientes de reflejante.";
export const REFLECTIVE_REQUISITO_TALLAS = "Deben tener al menos una talla marcada para reflejante.";
export const REFLECTIVE_REQUISITO_MUESTRAS = "Las muestras sin SKU no cuentan.";
export const REFLECTIVE_REQUISITO_ALCANCE = "También deben estar activos y ser de tus sucursales.";
