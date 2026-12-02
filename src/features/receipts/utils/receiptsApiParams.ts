import {
  RECEIPT_TAB_ESTATUS,
  SIN_PEDIDO,
  SIN_PROVEEDOR,
  type ReceiptTab,
} from "../constants/receiptsTables";

/**
 * `pedido=sin_pedido` y `proveedor=sin_proveedor` son valores de la URL: se
 * sustituyen por `con_pedido=false` y `con_proveedor=false`, como los piden
 * `recepciones/` y `calidad-inspecciones/`. Lo demás pasa igual.
 */
export const pedidoProveedorApiParams = <T extends string | number>(
  params: Readonly<Record<string, T>>,
): Record<string, T | "false"> => {
  const { pedido, proveedor, ...apiParams }: Record<string, T | "false"> = params;
  if (pedido === SIN_PEDIDO) apiParams.con_pedido = "false";
  else if (pedido !== undefined) apiParams.pedido = pedido;
  if (proveedor === SIN_PROVEEDOR) apiParams.con_proveedor = "false";
  else if (proveedor !== undefined) apiParams.proveedor = proveedor;
  return apiParams;
};

/**
 * Parámetros de la tabla de una pestaña → parámetros del endpoint. Los usan la
 * lista y la exportación.
 *
 * - `estatus` va siempre: el elegido (la tabla solo acepta los de su pestaña)
 *   o, si no hay, todos los de la pestaña.
 * - "Sin pedido" y "sin proveedor" se traducen con `pedidoProveedorApiParams`.
 */
export const receiptsApiParams = (
  tab: ReceiptTab,
  params: Readonly<Record<string, string | number>>,
): Record<string, string | number> => ({
  estatus: RECEIPT_TAB_ESTATUS[tab].join(","),
  ...pedidoProveedorApiParams(params),
});
