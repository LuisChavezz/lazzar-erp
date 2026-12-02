/**
 * Respuesta de `GET /ventas/pedidos/{id}/documentos/` (EC-914, backend #1225,
 * EC-916 y EC-920): cada documento que nació del pedido, en un bloque por tipo.
 *
 * Contrato:
 * - Siempre llegan las 15 llaves. Una lista vacía es "sin registros": hay
 *   permiso, pero ninguna fila visible. `null` es "sin permiso de lectura": el
 *   bloque no se muestra. Nunca se normaliza con `?? []`.
 * - Hoy solo cinco pueden llegar en `null` (nucleo-erp #1304 y #1322), nunca
 *   para admin ni superusuario:
 *   - `ordenes_produccion` y `salidas_maquila`: sin `R-PRODUCCION-OP`.
 *   - `cotizaciones`: sin ningún código de `CODIGOS_COTIZACIONES` ni de
 *     `CODIGOS_PEDIDO_NEUTRO` (backend). Los segundos son los de la regla
 *     `/orders`, así que solo pasa si la sesión conserva permisos ya retirados.
 *   - `facturas`: sin `R-CONTABILIDAD` ni `R-CONTABILIDAD-FACTURACION`; y
 *     `cobros`: sin `R-CONTABILIDAD` ni `R-CONTABILIDAD-CXC`. En ambas, solo si
 *     además su departamento no ve importes (`puede_ver_contabilidad`).
 * - Las 15 se tipan anulables a propósito (EC-1001): si el backend protege
 *   otra sección, la hoja la oculta en vez de fallar.
 * - Listas sin paginar, ordenadas por `id`.
 * - Todo es de la empresa del pedido. Para quien no es admin ni superusuario:
 *   - por sucursal: `ordenes_produccion`, OB/OR/OCM, `salidas_maquila`,
 *     `pickings`, `packings`, `despachos` (la de su packing),
 *     `movimientos_inventario`, `facturas` y `cobros` (uno con alguna línea de
 *     una factura de otra sucursal no sale);
 *   - por vendedor: `cotizaciones`, solo las suyas;
 *   - solo por empresa: `pre_ordenes`, `envios` y `ordenes_compra`.
 * - Fechas: un `DateField` llega como "YYYY-MM-DD" y un `DateTimeField` como
 *   ISO con hora; los dos pasan por `formatShortCalendarDate`.
 * - Decimales como NÚMERO JSON (`106185.24`), no como string: el endpoint arma
 *   las filas con `.values()` y no pasa por un serializer. Se tipan
 *   `number | string` para no depender de esa diferencia.
 */

/**
 * Fila de los bloques que comparten forma con `pedido.documentos`
 * (cotización, OC, órdenes de producción/bordado/reflejante/corte de manga y
 * packings, EC-920). `estatus` es el valor guardado (texto o código numérico,
 * según el modelo) y `estatus_label` su etiqueta. La cotización no tiene folio:
 * llega `null`.
 */
export interface PedidoDocumentoFila {
  id: number;
  folio: string | null;
  estatus: string | number | null;
  estatus_label: string | null;
  fecha: string | null;
}

export interface PedidoDocumentoPreOrden {
  id: number;
  origen: string;
  estatus: string;
  op_id: number | null;
  created_at: string;
  op_folio: string | null;
  /** `estatus_op` de la OP ligada (`7` Cancelado) y su etiqueta; `null` sin OP (EC-968). */
  op_estatus?: number | null;
  op_estatus_display?: string | null;
  /**
   * La pre-orden tiene OP, pero `crear-op` dejó ESTE pedido fuera de ella (un
   * pedido del resurtido cancelado, dado de baja o de otra sucursal). Entonces
   * los `op_*` llegan en `null` aunque la OP exista: no es de este pedido
   * (nucleo-erp#1437). `false` en las demás filas; ausente en respuestas
   * anteriores a ese cambio.
   */
  omitido?: boolean;
  /**
   * Por qué se omitió, como lo guardó `crear-op` ("cancelado", "dado de baja",
   * "de otra sucursal"). `null` si no se omitió o si la OP se creó antes de que
   * se registrara el motivo (EC-980).
   */
  motivo_omision?: string | null;
}

export interface PedidoDocumentoSalidaMaquila {
  id: number;
  folio: string;
  estatus: string;
  fecha_envio: string;
  fecha_recepcion: string | null;
  total_piezas: number | string;
  /**
   * Total del DOCUMENTO SM, que puede cubrir más de un pedido: nunca es un
   * importe de este pedido. `null` sin `R-PRODUCCION-COSTOS`. Sin moneda en la
   * respuesta: se pinta sin símbolo, como en la pantalla de SM.
   */
  total: number | string | null;
  centro_confeccion_nombre: string | null;
  op_folio: string | null;
  ob_folio: string | null;
  or_folio: string | null;
}

export interface PedidoDocumentoPicking {
  id: number;
  folio: string;
  /** Valor de `Picking.Estado` ("Pendiente", "Completado"…). */
  estado: string;
  /** NOMBRE del almacén donde están hoy las prendas (`Picking.almacen_actual`), no su id. */
  almacen_actual: string;
}

export interface PedidoDocumentoMovimiento {
  id: number;
  /** `ENTRADA`, `SALIDA`, `AJUSTE` o `TRANSFERENCIA`. */
  tipo_movimiento: string;
  fecha_movimiento: string | null;
  observaciones: string | null;
  /** Folio de la TR (sin su id): el detalle se abre por el `id` del movimiento. */
  transferencia_folio: string | null;
  origen: string | null;
  destino: string | null;
}

export interface PedidoDocumentoDespacho {
  id: number;
  guia: string;
  envio_id: number | null;
  packing_id: number;
  packing_folio: string;
  /**
   * `Despacho.estado` (nucleo-erp #1348): `"ACTIVO"` | `"CANCELADO"`. Opcional:
   * ausente en un backend anterior. Uno cancelado sigue en la lista, con su motivo.
   */
  estado?: string;
  /** `""` si no está cancelado. */
  motivo_cancelacion?: string;
  /**
   * Cuándo se entregó (nucleo-erp #1432); `null` sin entrega. Un despacho
   * entregado sigue `ACTIVO` pero ya no se cancela. Opcional: ausente en un
   * backend anterior.
   */
  fecha_entrega?: string | null;
}

/** `logistica.Envio`: el modelo no guarda más que el transportista (sin nombre en la respuesta). */
export interface PedidoDocumentoEnvio {
  id: number;
  transportista_id: number;
}

export interface PedidoDocumentoFactura {
  id: number;
  folio: string | null;
  estatus: string;
  fecha_emision: string | null;
  total: number | string;
  moneda_codigo: string | null;
}

/**
 * Aplicación de un cobro a UNA factura del pedido (`CobroDetalle`): un cobro
 * aplicado a dos facturas llega dos veces con el mismo `cobro_id`, distinto
 * `factura_folio`.
 */
export interface PedidoDocumentoCobro {
  cobro_id: number;
  importe_aplicado: number | string;
  folio: string | null;
  estatus: string;
  fecha: string | null;
  factura_folio: string | null;
  moneda_codigo: string | null;
}

/** Toda sección puede ser `null` (sin permiso); cuáles llegan así hoy, en el contrato de arriba. */
export interface PedidoDocumentos {
  cotizaciones: PedidoDocumentoFila[] | null;
  ordenes_compra: PedidoDocumentoFila[] | null;
  pre_ordenes: PedidoDocumentoPreOrden[] | null;
  ordenes_produccion: PedidoDocumentoFila[] | null;
  ordenes_bordado: PedidoDocumentoFila[] | null;
  ordenes_reflejante: PedidoDocumentoFila[] | null;
  ordenes_corte_manga: PedidoDocumentoFila[] | null;
  salidas_maquila: PedidoDocumentoSalidaMaquila[] | null;
  pickings: PedidoDocumentoPicking[] | null;
  packings: PedidoDocumentoFila[] | null;
  despachos: PedidoDocumentoDespacho[] | null;
  envios: PedidoDocumentoEnvio[] | null;
  movimientos_inventario: PedidoDocumentoMovimiento[] | null;
  facturas: PedidoDocumentoFactura[] | null;
  cobros: PedidoDocumentoCobro[] | null;
}
