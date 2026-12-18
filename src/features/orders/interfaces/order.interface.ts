import type { PreOrderRef } from "@/src/features/pre-orders/interfaces/pre-order.interface";
// El `estado` de un folio de picking es el MISMO enum que el del módulo WMS
// (`PickingEstado`), así que se importa en vez de redeclararse: son el mismo
// campo del mismo modelo servido por dos endpoints, y duplicar la unión los
// dejaría divergir en silencio. Import de solo tipo — sin costo en runtime ni
// acoplamiento real entre features (`OrderPickingFoliosSection` ya importa
// además `PICKING_STATUS_CONFIG` de ese módulo para pintarlo).
import type { PickingEstado } from "@/src/features/picking/interfaces/picking.interface";
import type { PedidoProgramacion, PedidoProgramacionConf } from "./pedido-programacion.interface";

/**
 * Configuración JSON congelada de un servicio de la talla (`bordado_config`,
 * `reflejante_config`, `corte_manga_config`, `cambio_talla_config`). El backend
 * los guarda como `JSONField` sin forma fija: `reflejante_config` viaja como
 * ARRAY y `bordado`/`corte_manga` como OBJETO (ver módulos OR/OCM), así que se
 * tipa laxo — esta vista de detalle solo necesita las banderas `lleva_*`, no
 * desglosar el contenido. `null` cuando el servicio no aplica.
 */
export type ServicioConfig = Record<string, unknown> | unknown[] | null;

/**
 * ── Seguimiento de picking (`tracker_picking`) ───────────────────────────────
 *
 * OJO con el FORMATO: TODOS los KPIs del tracker viajan como STRING, y el
 * backend NO los normalizó — un `Decimal` en cero se serializa como el literal
 * `"0"` y uno distinto de cero con 4 decimales (`"90.0000"`). O sea: el MISMO
 * campo llega con dos formatos según su valor. Los campos de origen ENTERO
 * (`total_prendas_*`) llegan sin decimales (`"90"`).
 *
 * Consecuencia para el consumidor: nunca hacer `split(".")` ni asumir 4
 * decimales. Se leen con `safeParseAmount` (tolera `"0"`, `"90.0000"` y
 * `null`) y se presentan con `formatQuantityValue`; los porcentajes pasan por
 * `parsePercentageValue`, que además acota al rango 0–100.
 */

/**
 * KPIs de avance de picking del PEDIDO COMPLETO (raíz de `PedidoDetail`).
 *
 * Los `pct_*` ya vienen en escala 0–100 (no 0–1) y topados por el backend en
 * `"100.0000"` — el frontend no los recalcula ni los reescala.
 *
 * NO son campos contables: son conteos de PRENDAS, así que el filtro por rol
 * del backend (`filtrar_campos_contabilidad_pedido`) no los toca y se pintan
 * para todos los roles.
 */
export interface PedidoTrackerPicking {
  /** Porcentaje del pedido con picking ASIGNADO. Escala 0–100. */
  pct_asignado_pedido: string;
  /** Porcentaje del pedido ya SURTIDO. Escala 0–100. */
  pct_surtido_pedido: string;
  /** Piezas totales del pedido. Origen ENTERO: llega sin decimales ("90"). */
  total_prendas_pedido: string;
  total_asignado: string;
  total_surtido: string;
}

/**
 * KPIs de avance de picking de UNA LÍNEA (`detalles[].tracker_picking`).
 * Mismas reglas de formato y de visibilidad que `PedidoTrackerPicking`; solo
 * cambian los nombres de los campos, que el backend sufija con `_linea`.
 */
export interface PedidoLineaTrackerPicking {
  pct_asignado_linea: string;
  pct_surtido_linea: string;
  /** Piezas de la línea. Origen ENTERO: llega sin decimales. */
  total_prendas_linea: string;
  total_asignado_linea: string;
  total_surtido_linea: string;
}

/**
 * Servicio extra facturable de un pedido (`PedidoServicioExtra`). NO reusa el
 * `QuoteExtraService` de cotizaciones: este trae `visible_en_factura` que aquel
 * no. `monto` es CONTABLE — el backend lo elimina de la respuesta para usuarios
 * sin rol contable, por eso es opcional.
 */
export interface PedidoServicioExtra {
  id: number;
  nombre: string;
  /** Contable: ausente para usuarios sin permiso de contabilidad. */
  monto?: string;
  /**
   * Sí existe en `PedidoServicioExtra` (`PositiveIntegerField(default=1)`) y el
   * serializer la expone con `fields="__all__"`. El comentario de arriba decía
   * que este modelo no la tenía —a diferencia de `QuoteExtraService`— y era
   * falso: el único campo que de verdad los separa es `visible_en_factura`. Se
   * declara porque la edición de Mesa de Control la rehidrata y la reenvía; sin
   * ella, guardar un pedido reseteaba a 1 cualquier servicio con cantidad > 1.
   */
  cantidad: number;
  visible_en_factura: boolean;
}

/**
 * Cabecera de un pedido (`Pedido`), tal como la devuelve `GET /ventas/pedidos/`
 * (listado) y, extendida con `detalles`, `GET /ventas/pedidos/{id}/` (detalle).
 *
 * IMPORTANTE — campos contables opcionales: el detalle (`retrieve`) pasa por
 * `filtrar_campos_contabilidad_pedido`, que ELIMINA (no anula) ~24 campos para
 * usuarios sin rol contable. El listado (`list`) hoy no filtra, pero se tipan
 * igual como opcionales aquí para que un consumidor del detalle no asuma su
 * presencia. Cada campo así marcado lleva el comentario "Contable".
 */
export interface Order {
  id: number;
  folio: string | null;
  folio_consecutivo: number | null;
  tipo_pedido: number;
  estatus: number;
  /**
   * Código crudo (`CharField(max_length=1)`, nullable), sin etiqueta del
   * backend. Se tipa como `string` y no como `PedidoClasificacion` porque es lo
   * que el serializer garantiza; se estrecha con `isPedidoClasificacion`.
   * Opcional: respuestas previas a la columna pueden no traerlo.
   */
  clasificacion?: string | null;
  // ── FKs (PKs crudas) ─────────────────────────────────────────────────────
  empresa: number;
  sucursal: number;
  serie_folio: number | null;
  cliente: number;
  cotizacion: number | null;
  moneda: number;
  // ── Origen del pedido (banderas siempre presentes) ───────────────────────
  recompra: boolean;
  chat_online: boolean;
  pedido_online: boolean;
  prospeccion: boolean;
  recomendacion: boolean;
  amazon: boolean;
  google: boolean;
  publicidad: boolean;
  mercado_libre: boolean;
  redes_sociales: boolean;
  otro: boolean;
  mailing: boolean;
  // ── Forma de pago y contacto de facturación ──────────────────────────────
  persona_pagos: string;
  correo_facturas: string;
  telefono_pagos: string;
  oc: string | null;
  /** Contable. */
  forma_pago?: string;
  /** Contable. */
  metodo_pago?: string;
  /** Contable. */
  uso_cfdi?: string;
  // ── Snapshot fiscal del cliente (foto al momento del pedido) ──────────────
  cliente_razon_social: string | null;
  cliente_nombre: string | null;
  cliente_rfc: string | null;
  /** PK cruda del régimen fiscal SAT (sin etiqueta en el serializer). */
  cliente_regimen_fiscal: number | null;
  cliente_direccion_fiscal: string | null;
  cliente_colonia: string | null;
  cliente_codigo_postal: string | null;
  cliente_ciudad: string | null;
  cliente_estado: string | null;
  cliente_giro_empresarial: string | null;
  // ── Condiciones de pago ──────────────────────────────────────────────────
  /** Contable. */
  anticipo_total?: boolean;
  /** Contable. */
  anticipo_parcial?: boolean;
  /** NO contable: sobrevive el filtro. */
  vendedor_autoriza: boolean;
  /** Contable. */
  pago_antes_embarque?: boolean;
  /** Contable. */
  por_confirmar?: boolean;
  /** Contable. */
  otra_cantidad?: boolean;
  /** Contable. */
  monto?: string | null;
  // ── Envío ────────────────────────────────────────────────────────────────
  empaque_ecologico: boolean;
  embarque_parcial: boolean;
  comentarios_parcialidad: string | null;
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
  // ── Servicios extra (importes) ───────────────────────────────────────────
  /** Contable. */
  envio?: string;
  /** Contable. */
  programa_bordados?: string;
  /** Contable. */
  bordado_pantalones_extras?: string;
  /** NO contable: sobrevive el filtro. */
  bordado_logotipo: boolean;
  /** Contable. */
  serigrafia?: string;
  /** Contable. */
  reflejante?: string;
  observaciones: string | null;
  // ── Cargos adicionales y totales ─────────────────────────────────────────
  /** Contable. */
  flete?: string;
  /** Contable. */
  seguros?: string;
  /** Contable. */
  anticipo?: string;
  /** Contable. */
  subtotal?: string;
  /** Contable. */
  descuento_global?: string;
  /** Contable. */
  ieps?: string;
  /** Contable: porcentaje entero (p.ej. 16), NO un importe. */
  iva?: number;
  /** Contable: IVA en importe, texto con 2 decimales (`gran_total - importe_sin_iva`, EC-571). */
  importe_iva?: string;
  /** Contable. */
  gran_total?: string;
  // ── Metadatos ────────────────────────────────────────────────────────────
  activo: boolean;
  created_at: string | null;
  updated_at: string | null;
  fecha_confirmacion: string | null;
  servicios_extras: PedidoServicioExtra[];
}

/**
 * Renglón del listado `GET /ventas/pedidos/` (`PedidoListSerializer`).
 *
 * El listado NO reusa `Order`: el backend expone un serializer minimalista,
 * casi todo escalares más `programacion_conf`/`parcialidades` (sin
 * `detalles`/`tallas`/`servicios_extras`/`documentos`)
 * para que la tabla no pague el shape completo del detalle — mismo precedente
 * que `TransferenciaListItem` vs `TransferenciaDetail`.
 *
 * `subtotal` y `gran_total` son opcionales, como en `Order`: el `list` QUITA
 * ambas claves a quien no ve importes de pedidos (contabilidad de ventas o de
 * compras, nucleo-erp #947/#963, EC-784). Quien los pinta o los suma debe
 * tolerar que falten. El resto de campos conserva el tipo de `Order`.
 */
export interface PedidoListItem {
  id: number;
  folio: string | null;
  folio_consecutivo: number | null;
  oc: string | null;
  cliente_razon_social: string | null;
  cliente_nombre: string | null;
  /**
   * C.P. de ENVÍO capturado en el pedido, el de la columna «C.P.»; viene aunque
   * no se vean importes. Un dato viejo puede traer `""` o texto sucio: se pinta
   * con `textOrDash`.
   */
  codigo_postal: string | null;
  /** C.P. FISCAL del cliente congelado en el pedido, el del CFDI; no es el de envío. */
  cliente_codigo_postal: string | null;
  /** Ausente sin permiso de importes (ver arriba). */
  gran_total?: string;
  /** Ausente sin permiso de importes (ver arriba). */
  subtotal?: string;
  created_at: string | null;
  fecha_confirmacion: string | null;
  estatus: number;
  activo: boolean;
  cliente: number;
  moneda: number;
  /** Código ISO de `moneda` (EC-1149); viene aunque no se vean importes. */
  moneda_codigo: string | null;
  /** Etiqueta del backend; la UI usa las constantes locales (`pedidoStatus.ts`). */
  estatus_display: string;
  /** Código crudo, igual que en `Order`; se estrecha con `isPedidoClasificacion`. */
  clasificacion: string | null;
  /** Etiqueta del backend; la UI usa `getPedidoClasificacionLabel`. */
  clasificacion_display: string | null;
  /**
   * Fechas-calendario `"YYYY-MM-DD"` (sin hora): los días de la
   * `clasificacion` contados desde el día en que se asignó (nucleo-erp#1273);
   * `fecha_confirmacion` ya no las mueve. `null` cuando no hay clasificación
   * que las fije. Se
   * formatean con `timeZone: "UTC"` para no pintar el día anterior en México.
   */
  fecha_entrega_min: string | null;
  fecha_entrega_max: string | null;
  /** `null`, `{}` o `{ programaciones: [...] }` (ver `PedidoProgramacionConf`). */
  programacion_conf: PedidoProgramacionConf | null;
  /** Piezas del pedido: todas las tallas, muestras incluidas; 0 sin tallas (EC-571). */
  piezas: number;
  /**
   * Techo de la programación: el mismo `total_piezas` con el que valida
   * `PATCH .../programar/`. Muestras incluidas (backend #912), así que hoy es
   * igual a `piezas`; 0 sin tallas. Solo existe en el listado, y es opcional
   * porque un backend anterior a #906 no lo manda (EC-737).
   */
  piezas_programables?: number;
  /** Piezas de líneas de muestra; 0 si no tiene. Opcional: backend anterior a #913. */
  piezas_muestra?: number;
  /**
   * `programacion_conf.programaciones` en top-level (`[]` sin programar). Viene
   * de un `JSONField`: se lee con `getProgramacionesValidas`.
   */
  parcialidades?: PedidoProgramacion[];
  /**
   * Piezas ya SURTIDAS por WMS (suma de `cantidad_surtida_picking` de todas
   * las tallas; lo mismo que `tracker_picking.total_surtido` del detalle).
   * Opcional: pedido al backend; sin él la columna "Surtido" muestra "—".
   */
  piezas_surtidas?: number;
  /** Vendedor de la cotización de origen; `null` si el pedido no viene de una (EC-571). */
  vendedor_nombre: string | null;
  /**
   * Retenido por Mesa de Control (`retener/`, nucleo-erp#1352): congelado sin
   * cancelarse. El listado solo trae la bandera y el motivo; la fecha y quién
   * lo retuvo vienen en el detalle (`PedidoRetencion`). Opcionales por
   * despliegues anteriores del backend: ausente se lee como no retenido.
   */
  retenido?: boolean;
  /** `""` sin retención. */
  motivo_retencion?: string;
}

/**
 * Retención de Mesa de Control en el DETALLE (`GET /ventas/pedidos/{id}/`) y en
 * la respuesta de `retener/` y `liberar/` (nucleo-erp#1352, #1369). Solo
 * cambia por esas dos acciones (de solo lectura en `PATCH` y en
 * `editar-mesa-control/`) y no toca `estatus`. Sin retención: `retenido:
 * false`, `motivo_retencion: ""` y los otros tres `null`.
 */
export interface PedidoRetencion {
  retenido: boolean;
  motivo_retencion: string;
  /** ISO 8601 con hora. */
  fecha_retencion: string | null;
  /** Id del usuario que lo retuvo. */
  retenido_por: number | null;
  /** Nombre completo o correo de quien lo retuvo; `null` si no hay. */
  retenido_por_nombre: string | null;
}

/**
 * Talla de una línea del detalle de pedido (`PedidoDetalleLinea.tallas`). La
 * VARIANTE VENDIBLE concreta vive aquí (no en la línea): cada talla trae su
 * propia `variante`/`variante_sku` y `cantidad` — a diferencia del patrón
 * plano producto XOR variante de `transferencia_detalle`/`picking_detalle`.
 *
 * `variante` es opcional por talla (`on_delete=SET_NULL`): cuando falta,
 * `variante`/`variante_nombre`/`variante_sku` llegan en `null`.
 */
export interface PedidoDetalleTalla {
  id: number;
  talla: number;
  talla_nombre: string;
  variante: number | null;
  /** Nombre completo de la variante; cae al SKU si el nombre viene vacío. */
  variante_nombre: string | null;
  variante_sku: string | null;
  cantidad: number;
  /** Contable. */
  precio_unitario?: string | null;
  /** Contable. */
  subtotal_talla?: string;
  // ── Banderas de servicios (siempre presentes) + su config congelada ──────
  lleva_bordado: boolean;
  bordado_config: ServicioConfig;
  lleva_reflejante: boolean;
  reflejante_config: ServicioConfig;
  lleva_corte_manga: boolean;
  corte_manga_config: ServicioConfig;
  lleva_cambio_talla: boolean;
  cambio_talla_config: ServicioConfig;
  // ── Avance de picking de ESTA talla ──────────────────────────────────────
  // Acumulado de TODOS los pickings del pedido para esta talla (los pickings
  // son parciales y repetibles). Strings con el formato inconsistente que
  // documenta `PedidoTrackerPicking`: un cero llega como `"0"`, no `"0.0000"`.
  // NO son contables — se pintan para todos los roles.
  cantidad_asignada_picking: string;
  cantidad_surtida_picking: string;
  // ── SKU de muestra ───────────────────────────────────────────────────────
  /**
   * SKU de producción VINCULADO a esta talla (guardado). Solo lo escribe
   * `POST /ventas/pedidos/{id}/vincular-sku-muestra/`; `null` mientras no se
   * vincule y en las líneas de catálogo.
   */
  sku_muestra: string | null;
  /**
   * SKU que Producción tiene DISPONIBLE hoy para esta talla (solo lectura, no
   * se guarda en el pedido). `null` si la línea no es de muestra, si no hay
   * variante de producción activa o si su SKU está vacío.
   *
   * OPCIONAL por el mismo motivo que `tracker_picking`: el backend que lo
   * expone es más nuevo que este frontend, así que una respuesta anterior llega
   * sin la clave. Ausente se trata como `null` (ver `sampleSkuTallaState`).
   */
  sku_produccion?: string | null;
}

/**
 * Línea de `PedidoDetail.detalles`: una combinación PRODUCTO + COLOR (no una
 * variante concreta) — el desglose por talla/variante va anidado en `tallas`,
 * y `cantidad_total` es la suma de sus cantidades (para vistas resumidas).
 *
 * `costo_unitario` se tipa por completitud del contrato pero NO se muestra en
 * la UI operativa (es dato de costo/margen interno): misma convención que
 * `QuoteById.detalles[].costo_unitario`, tipado pero nunca renderizado por
 * `QuoteDetailsProducts` — los costos solo se exhiben en los reportes de
 * valuación de inventario (`system/reports`). Los cuatro importes de la línea
 * son CONTABLES (el backend los elimina para usuarios sin rol contable).
 */
export interface PedidoDetalleLinea {
  id: number;
  /**
   * PK del producto de catálogo. NULLABLE por contrato
   * (`PedidoDetalle.producto` es `null=True, blank=True`): una línea de MUESTRA
   * no apunta al catálogo y lleva el nombre libre en
   * `producto_nombre_externo`. Mismo par que `CotizacionDetalle`.
   */
  producto: number | null;
  /**
   * OPCIONAL Y NULLABLE a propósito, igual que en `QuoteById`: el serializer lo
   * declara como `CharField(source="producto.nombre", read_only=True)` SIN
   * `default=None`, así que con `producto = null` DRF lanza `SkipField` y la
   * clave ni siquiera aparece en el JSON — no llega como `null`, llega ausente.
   */
  producto_nombre?: string | null;
  /** Nombre libre de la línea de muestra. `null` en líneas de catálogo. */
  producto_nombre_externo?: string | null;
  /**
   * SKU base de la línea: `producto.codigo + color.codigo` (ej. `"6003703"`),
   * prefijo común de los `tallas[].variante_sku`. Lo calcula el backend; `null`
   * sin producto (muestras), sin color, o si alguno no tiene código. NO es
   * contable. Nunca se deriva en el cliente recortando un `variante_sku`.
   */
  sku_base: string | null;
  /**
   * Código Proscai del producto. Opcional: `GET /ventas/pedidos/{id}/` no lo
   * manda hoy en `detalles[]` (nucleo-erp main, EC-1054); `OrderPickingBySizeSection`
   * conserva su guarda por si se agrega.
   */
  cod_proscai?: string | null;
  color: number | null;
  color_nombre: string | null;
  /** Color en hex (ej. `"#000000"`) — se pinta como swatch junto al nombre. */
  color_codigo_hex: string | null;
  /**
   * PK de la `DireccionCliente` de ESTA línea (`fields="__all__"`, así que
   * siempre viene: entero o `null`). NINGUNA pantalla lo captura ni lo muestra
   * —el domicilio que se ve en la UI es el de la CABECERA (`direccion_envio` y
   * compañía, texto plano)— y hoy es `null` en todo lo que crea esta app.
   *
   * Se declara porque la edición de Mesa de Control BORRA Y RECREA el detalle:
   * sin arrastrarlo de la lectura al payload, un valor puesto por fuera (admin,
   * API directa) se perdería en silencio al guardar. Es un PASSTHROUGH opaco —
   * ver `usePedidoMesaControlEditForm`.
   */
  direccion_envio_cliente: number | null;
  /** Contable. */
  precio_lista?: string | null;
  /** Contable. */
  precio_unitario?: string;
  /** Contable. */
  costo_unitario?: string | null;
  /** Contable. */
  subtotal_linea?: string;
  cantidad_total: number;
  tallas: PedidoDetalleTalla[];
  /**
   * Avance de picking de la línea (producto+color), agregando sus tallas. NO
   * contable: se pinta para todos los roles. Ver `PedidoLineaTrackerPicking`
   * para el formato de los strings.
   *
   * Opcional por el mismo motivo que el `tracker_picking` de la raíz: una
   * respuesta de un backend anterior al campo no lo trae, y el tipo debe
   * obligar a comprobarlo en vez de prometerlo.
   */
  tracker_picking?: PedidoLineaTrackerPicking;
}

/**
 * Un picking del pedido, tal como lo lista `folios_picking` en el retrieve
 * (`GET /ventas/pedidos/{id}/`). Un pedido acumula VARIOS pickings a lo largo
 * del tiempo (son parciales y repetibles por talla), así que esto es el
 * historial de surtido del pedido.
 *
 * NO reusa la interfaz `Picking` del módulo WMS, a propósito: es otro
 * serializer, más chico (sin `picking_detalle`/`prioridad`/`tipo`/`fecha_*`) y
 * con OTROS NOMBRES para el mismo dato — aquí el almacén origen es
 * `almacen_origen`/`almacen_origen_nombre`, mientras que `Picking` lo llama
 * `almacen`/`almacen_nombre`. Tipar esto como `Picking` compilaría en falso y
 * dejaría `almacen_origen_nombre` fuera del tipo.
 *
 * `total_lineas`/`total_lineas_completas` describen SOLO las líneas de ESTE
 * folio (esta entrega), NO el avance del pedido — misma advertencia que ya
 * lleva `Picking` en el módulo WMS. El avance del pedido es `tracker_picking`
 * y nada más; sumar estos contadores entre folios daría otra cosa.
 *
 * Nullables: `almacen_destino`/`almacen_destino_nombre` y
 * `operador`/`operador_nombre` lo son en el esquema (hoy no hay filas nulas en
 * producción, pero el contrato las permite), así que la UI cae a "—".
 */
export interface PedidoFolioPicking {
  id: number;
  folio: string;
  estado: PickingEstado;
  created_at: string;
  /**
   * Almacén del picking (`Picking.almacen`): el ORIGEN al crearlo, el almacén
   * nuevo tras un traslado. Ojo con el nombre — ver arriba.
   */
  almacen_origen: number;
  almacen_origen_nombre: string;
  almacen_destino: number | null;
  almacen_destino_nombre: string | null;
  /**
   * Dónde están HOY las prendas de este folio, con la misma regla que
   * `Picking.almacen_actual` (resuelta por el backend). Es lo que muestra la
   * sección de folios: tras un traslado, origen y destino ya no lo describen.
   */
  almacen_actual: number;
  almacen_actual_nombre: string;
  operador: number | null;
  operador_nombre: string | null;
  /** Líneas de ESTE folio, no del pedido. */
  total_lineas: number;
  total_lineas_completas: number;
  /** Strings con el formato inconsistente de `PedidoTrackerPicking`. */
  cantidad_asignada_total: string;
  cantidad_surtida_total: string;
}

/**
 * Respuesta de `GET /ventas/pedidos/{id}/`: la cabecera del pedido más
 * `detalles` (líneas producto+color con tallas anidadas). Funciona igual con o
 * sin cotización ligada
 * (`cotizacion: null`) — el detalle ya no depende de ella.
 *
 * Extiende `Order` (en vez de redeclarar) siguiendo el precedente de
 * `TransferenciaDetail extends TransferenciaListItem`: el detalle es asignable
 * donde se espera un renglón del listado. Misma advertencia que allá: si el
 * serializer de detalle llegara a divergir de `Order` en algún campo de
 * cabecera, TypeScript NO lo señalaría, porque este tipo hereda lo que sea que
 * declare aquel.
 *
 * El backend también manda `documentos` (la lista de documentos del pedido),
 * que el frontend ya no lee: la hoja "Documentos" sale de
 * `GET /ventas/pedidos/{id}/documentos/` (EC-914), así que no se tipa.
 * `tracker_picking` y `folios_picking` son opcionales — ver sus notas abajo.
 */
export interface PedidoDetail extends Order {
  detalles: PedidoDetalleLinea[];
  /**
   * Avance de picking del PEDIDO COMPLETO. Va aquí y NO en `Order`: el
   * serializer del listado (`PedidoListSerializer` → `PedidoListItem`) no lo
   * expone, y `Order` es la forma que comparten listado y detalle.
   *
   * OPCIONAL a propósito: el backend que lo introdujo
   * es más nuevo que este frontend, así que un despliegue anterior (o un
   * rollback) responde sin el campo. Tipar el hueco obliga a que TODO consumidor
   * lo compruebe, en vez de dejar que el tipo prometa algo que la respuesta
   * puede no traer y reventar con "Cannot read properties of undefined".
   */
  tracker_picking?: PedidoTrackerPicking;
  /**
   * Pre-orden de producción. Solo en el detalle; `null` si no tiene o la única
   * está cancelada. Opcional por despliegues anteriores del backend.
   */
  pre_orden?: PreOrderRef | null;
  /**
   * Historial de pickings del pedido (el backend excluye los cancelados).
   * Opcional por el mismo motivo que `tracker_picking`; la UI cae a `[]`.
   */
  folios_picking?: PedidoFolioPicking[];
  /**
   * Programación de Mesa de Control. La traen el DETALLE (`PedidoSerializer`,
   * `__all__`, de solo lectura) y también el listado (ver
   * `PedidoListItem.programacion_conf`). Se escribe
   * únicamente con `PATCH /ventas/pedidos/{id}/programar/`.
   *
   * Opcional y nullable: el `JSONField` admite `null`, y un backend anterior a
   * la columna responde sin la clave.
   */
  programacion_conf?: PedidoProgramacionConf | null;
  /**
   * Destinos a los que `programar` admite enviar este pedido (códigos de la
   * lista blanca, p. ej. `["EMBARQUE", "APARTADO"]`). Solo el DETALLE lo trae.
   * Opcional por la misma razón que `programacion_conf`.
   */
  destinos_aplicables?: string[];
  /**
   * Rango de entrega estimado (solo lectura): el backend lo FIJA el día en que
   * se asigna la `clasificacion`, sumándole sus días (nucleo-erp#1273). Capturar
   * o cambiar `fecha_confirmacion` ya no lo mueve; cambiar la clasificación lo
   * recalcula desde ese día. Los pedidos clasificados antes del cambio
   * conservan las fechas que tenían. `fecha_entrega_max` es la
   * `fecha_compromiso` de la trazabilidad. Fechas-calendario `"YYYY-MM-DD"`,
   * SIN hora: formatearlas con `parseLocalDate`/`formatLocalDate`, nunca con
   * `new Date(value)`, que las lee como medianoche UTC y en México pinta el día
   * anterior. `null` cuando `clasificacion` es `null`/`""`/`X`. Solo el
   * DETALLE las trae; el listado no.
   */
  fecha_entrega_min: string | null;
  fecha_entrega_max: string | null;
  /**
   * Retención de Mesa de Control (ver `PedidoRetencion`). Opcionales por
   * despliegues anteriores del backend: ausentes se leen como no retenido.
   */
  retenido?: PedidoRetencion["retenido"];
  motivo_retencion?: PedidoRetencion["motivo_retencion"];
  fecha_retencion?: PedidoRetencion["fecha_retencion"];
  retenido_por?: PedidoRetencion["retenido_por"];
  retenido_por_nombre?: PedidoRetencion["retenido_por_nombre"];
}
