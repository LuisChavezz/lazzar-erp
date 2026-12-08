export interface OperationsQuoteEmbroideryLocation {
  dtf: boolean;
  codigo: string;
  imagen: string;
  alto_cm: number;
  ancho_cm: number;
  pantones: string | null;
  revelado: boolean;
  sublimado: boolean;
  color_hilo: string | null;
  serigrafia: boolean;
  nuevo_ponchado: boolean;
}

export interface OperationsQuoteEmbroideryConfig {
  notas: string;
  ubicaciones: OperationsQuoteEmbroideryLocation[];
}

export interface OperationsQuoteReflectiveConfig {
  opcion: string;
  posicion: string;
  tipo: string;
}

export interface OperationsQuoteCutSleeveConfig {
  tipo: string;
}

export interface OperationsQuoteSizeChangeConfig {
  [key: string]: string | number | boolean | null;
}

export interface OperationsQuoteSize {
  id: number;
  talla_nombre: string;
  cantidad: number;
  precio_unitario: string;
  subtotal_talla: string;
  lleva_bordado: boolean;
  bordado_config: OperationsQuoteEmbroideryConfig | null;
  lleva_reflejante: boolean;
  reflejante_config: OperationsQuoteReflectiveConfig[] | null;
  lleva_corte_manga: boolean;
  corte_manga_config: OperationsQuoteCutSleeveConfig | null;
  lleva_cambio_talla: boolean;
  cambio_talla_config: OperationsQuoteSizeChangeConfig | null;
  /** `null` en una muestra y en un producto sin `codigo` ni `cod_proscai` (nucleo-erp#1686). */
  sku: string | null;
  cotizacion_detalle: number;
  talla: number;
}

export interface OperationsQuoteDetail {
  id: number;
  tallas: OperationsQuoteSize[];
  producto_nombre: string;
  color_nombre: string | null;
  color_codigo_hex: string | null;
  precio_lista: string;
  precio_unitario: string;
  costo_unitario: string | null;
  subtotal_linea: string;
  cotizacion: number;
  producto: number;
  color: number | null;
  direccion_envio_cliente: string | null;
}

export interface OperationsQuoteExtraService {
  id: number;
  nombre: string;
  monto: string;
  cantidad: number;
  visible_en_factura: boolean;
  created_at: string;
  updated_at: string;
  cotizacion: number;
}

export interface OperationsQuote {
  id: number;
  estatus_label: string;
  detalles: OperationsQuoteDetail[];
  servicios_extras: OperationsQuoteExtraService[];
  /**
   * El CONTACTO del cliente (`cliente.nombre`, "Nombre de contacto" en el alta
   * de clientes), no un nombre comercial; `null` sin cliente. Para mostrar el
   * cliente usa `getQuoteClienteLabel` (`utils/quoteClienteLabel.ts`, EC-810).
   */
  cliente_nombre: string | null;
  /** La empresa (`cliente.razon_social`): puede venir en blanco; `null` sin cliente. */
  cliente_razon_social: string | null;
  /**
   * Pedido generado a partir de esta cotización, resuelto por el backend con un
   * `Subquery` sobre `Pedido` (ver `_apply_filters` en `CotizacionViewSet`).
   *
   * Ambos campos son NULL-ables y en la mesa de control lo son a menudo: el
   * listado solo trae cotizaciones en estatus 2 (EN REVISION) y 5 (CAMBIOS
   * SOLICITADOS), y el pedido nace al autorizar. Una cotización recién enviada a
   * revisión todavía no tiene pedido; una que fue autorizada y luego se editó
   * dentro de la ventana permitida vuelve a estatus 5 conservando el suyo.
   * Además `Pedido.folio` es NULL-able por sí mismo.
   */
  pedido_id: number | null;
  pedido_folio: string | null;
  piezas: number;
  /**
   * Importe sin IVA. Llega como NÚMERO (`SerializerMethodField` con un
   * `Decimal`), aunque el schema de OpenAPI lo declare `string`.
   */
  importe_sin_iva: number;
  /** IVA en importe, texto con 2 decimales. Solo lectura (EC-571). */
  importe_iva: string;
  estatus: number;
  autorizada_at: string | null;
  cambios_solicitados_at: string | null;
  aprobado_snapshot: string | null;
  created_at: string;
  updated_at: string;
  telefono_pagos: string;
  oc: string;
  forma_pago: string;
  metodo_pago: string;
  uso_cfdi: string;
  anticipo_total: boolean;
  anticipo_parcial: boolean;
  vendedor_autoriza: boolean;
  pago_antes_embarque: boolean;
  por_confirmar: boolean;
  otra_cantidad: boolean;
  monto: string;
  embarque_parcial: boolean;
  comentarios_parcialidad: string;
  destinatario: string | null;
  empresa_envio: string | null;
  telefono_envio: string | null;
  celular_envio: string | null;
  direccion_envio: string | null;
  colonia_envio: string | null;
  codigo_postal: string | null;
  ciudad_envio: string | null;
  estado_envio: string | null;
  referencias: string | null;
  envio: string;
  programa_bordados: string;
  bordado_pantalones_extras: string;
  bordado_logotipo: boolean;
  serigrafia: string;
  reflejante: string;
  observaciones: string;
  flete: string;
  seguros: string;
  anticipo: string;
  subtotal: string;
  descuento_global: string;
  ieps: string;
  iva: number;
  gran_total: string;
  empresa: number;
  vendedor: number;
  /** Nombre del vendedor. Opcional: pedido al backend; sin él se ve "—". */
  vendedor_nombre?: string | null;
  sucursal: number;
  /** PK del cliente; `null` en un borrador guardado sin cliente (EC-810). */
  cliente: number | null;
  oportunidad: number | null;
  /** PK de la moneda; `null` en un borrador sin moneda elegida (EC-617). */
  moneda: number | null;
  /**
   * Código ISO de la moneda (`moneda.codigo_iso`), `null` sin moneda. La llave
   * siempre viene en el listado (EC-617).
   */
  moneda_codigo: string | null;
}

/**
 * Respuesta de las cuatro acciones de mesa de control (`autorizar`, `rechazar`,
 * `aceptar-cambios`, `rechazar-cambios`). NO es la fila del listado:
 * `cotizacion` llega con `CotizacionSerializer` —el modelo plano, sin
 * `estatus_label`, `cliente_nombre`, `pedido_id` ni lo demás que el listado
 * deriva aparte—. Solo se tipa lo que se usa. `pedido` solo viene al autorizar,
 * que es cuando nace. `pedido_id` solo viene al aceptar cambios: la acción
 * reescribe los renglones, servicios extras y totales de ese pedido.
 * `rechazar` y `rechazar-cambios` no traen ninguno de los dos.
 *
 * `motivo_rechazo` va aparte del `Pick`: lo trae la cotización de la acción,
 * pero NO la fila del listado, así que no se declara en `OperationsQuote`.
 */
export interface OperationsQuoteActionResponse {
  cotizacion: Pick<
    OperationsQuote,
    "id" | "estatus" | "autorizada_at" | "cambios_solicitados_at" | "updated_at"
  > & { motivo_rechazo: string | null };
  pedido?: { id: number; folio: string | null };
  pedido_id?: number;
}
