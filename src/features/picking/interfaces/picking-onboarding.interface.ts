import type { OnboardingPedidoSelectorRow } from "@/src/features/orders/interfaces/onboarding-pedido-selector.interface";

/**
 * Contratos del endpoint de onboarding de picking
 * (`GET /wms/pickings/onboarding/`).
 *
 * El frontend lo pide de DOS formas:
 *
 *  - `?vista=catalogos` → los catálogos para armar el encabezado
 *    (`operadores`/`almacenes*`, ver `PickingOnboardingCatalogData`), sin
 *    pedidos. Los pedidos se eligen en `onboarding/pedidos/`
 *    (`PickingPedidoSelectorRow`, EC-1096), ya filtrados por el backend a
 *    `activo=True`, `estatus ∈ [3, 4]` (AUTORIZADA / EN PROCESO), no retenidos
 *    y con al menos una programación de Mesa de Control con algo pendiente,
 *    acotados a la empresa y sucursales del usuario — por eso el frontend NO
 *    replica esos filtros.
 *
 *  - CON `?pedido={id}&vista=detalle` → SOLO `pedido` (el elegido), los dos
 *    almacenes, `header` y `picking_detalle` (EC-987: sin los catálogos, ver
 *    `PickingOnboardingDetailData`). `picking_detalle` es una fila POR TALLA
 *    del pedido con el pendiente real calculado sobre TODOS los pickings no cancelados de ese pedido. Estos
 *    pendientes cambian con el tiempo (otro operador/otra pestaña puede surtir
 *    entre que se carga el formulario y se envía), así que NO deben cachearse
 *    por mucho (ver `usePickingOnboardingDetail`).
 *
 * Todas las cantidades viajan como STRING decimal (mismo criterio que el resto
 * de importes/cantidades del contrato). Los nombres de campo se conservan en
 * español tal cual el API.
 */

/**
 * Almacén hacia el que el backend sugiere surtir una programación. Lo resuelve
 * él a partir del `destino` para los cinco destinos (p. ej. APARTADO → APARTADOS,
 * EMBARQUE → EMBARQUE, BORDADO → BORDADOS, en la empresa y sucursal del pedido;
 * nucleo-erp#1842). Solo si falta o no es opción, el front cae al mapa por nombre
 * de `conAlmacenPorDestino` (`pickingProgramacionAvance.ts`).
 */
export interface PickingOnboardingAlmacenSugerido {
  id: number;
  nombre: string;
}

/**
 * Una parcialidad que Mesa de Control programó para el pedido
 * (`programacion_conf.programaciones` del backend), en la forma de SOLO
 * LECTURA que expone el onboarding: sin el sello `fecha`/`usuario_*`.
 *
 * Se tipa aparte de `PedidoProgramacion` (orders) a propósito: ese tipo
 * describe lo que guarda Mesa de Control y no lleva `almacen_sugerido`, que es
 * una sugerencia de este endpoint.
 */
export interface PickingOnboardingProgramacion {
  /**
   * Código del destino (BORDADO, REFLEJANTE, CORTE_MANGA, EMBARQUE, APARTADO).
   * Se tipa `string` porque se guarda en un `JSONField`: puede traer un código
   * que el frontend no conoce.
   */
  destino: string;
  /** Piezas programadas (entero ≥ 1). Es lo PLANEADO, no lo pendiente de surtir. */
  cantidad: number;
  /** Nota de Mesa de Control; siempre string (`""` cuando no hay). */
  comentarios: string;
  /**
   * nucleo-erp#1279: lo ya asignado en surtidos no cancelados que abonan a este
   * destino, repartido de la primera a la última parcialidad del destino (lo
   * que se pasa queda en la última, con `surtido > cantidad`), y lo que falta.
   * Opcionales: un backend anterior no los manda.
   */
  surtido?: number;
  pendiente?: number;
  /**
   * `null` cuando el destino no tiene almacén propio (EMBARQUE, REFLEJANTE,
   * CORTE_MANGA) o la sucursal del pedido no tiene uno utilizable.
   */
  almacen_sugerido: PickingOnboardingAlmacenSugerido | null;
}

/**
 * Fila de `GET /wms/pickings/onboarding/pedidos/` (EC-1096): un pedido por
 * surtir con sus programaciones y su avance (`surtido`/`pendiente`), SIN
 * `almacen_sugerido` (llega con el detalle del pedido, `?pedido=&vista=detalle`).
 * `cantidad` puede traer decimales.
 */
export interface PickingPedidoSelectorRow extends OnboardingPedidoSelectorRow {
  programaciones: {
    destino: string;
    cantidad: number;
    comentarios: string;
    surtido: number;
    pendiente: number;
  }[];
}

/** El pedido elegido, con el `almacen_sugerido` de cada programación (`?pedido=&vista=detalle`). */
export interface PickingOnboardingPedido {
  id: number;
  folio: string;
  cliente: number;
  cliente_nombre: string | null;
  sucursal: number;
  sucursal_nombre: string | null;
  /** Parcialidades programadas; nunca vacío en el listado (solo trae programados). */
  programaciones: PickingOnboardingProgramacion[];
}

/**
 * Operador disponible para asignarse al picking — selector visible del Paso 1
 * (ver `PickingWizardStep1`). El usuario autenticado se preselecciona por
 * conveniencia si aparece en esta lista, pero el campo sigue siendo editable:
 * cualquier operador de la lista puede elegirse.
 */
export interface PickingOnboardingOperador {
  id: number;
  nombre: string;
}

/**
 * Almacén disponible, acotado a la empresa/sucursales del usuario.
 *
 * Es la forma MÍNIMA (cuatro campos): la que el backend usa para los
 * singletons sugeridos `almacen_origen`/`almacen_destino` (`serializar_almacen`).
 * Las LISTAS de selector traen además los flags de operación — ver
 * `PickingOnboardingAlmacenOpcion`.
 */
export interface PickingOnboardingAlmacen {
  id: number;
  codigo: string;
  nombre: string;
  /**
   * NULLABLE: es el `sucursal_id` del catálogo, y `Almacen.sucursal` se declara
   * `null=True, blank=True`. Un almacén sin sucursal es de ALCANCE EMPRESA y el
   * backend lo acepta como destino de cualquier pedido (solo compara sucursales
   * cuando el almacén trae una), así que quien filtre por sucursal debe dejarlo
   * pasar en vez de descartarlo — ver `destinoOptions` en `PickingWizardStep1`.
   */
  sucursal: number | null;
}

/**
 * Entrada de las listas de almacenes del onboarding
 * (`almacenes` / `almacenes_origen` / `almacenes_destino`).
 *
 * Añade los flags del catálogo con los que el backend arma los subconjuntos y
 * que además VUELVE A VALIDAR en el `POST` (un origen sin `permite_salida` o
 * un destino sin `permite_entrada` son un 400 con clave de campo). Se tipa
 * aparte de `PickingOnboardingAlmacen` porque los singletons sugeridos NO los
 * traen: darlos por presentes ahí sería mentirle al tipo.
 */
export interface PickingOnboardingAlmacenOpcion extends PickingOnboardingAlmacen {
  tipo_almacen: string | null;
  permite_entrada: boolean;
  permite_salida: boolean;
  permite_transferencia: boolean;
}

/**
 * KPIs de surtido del pedido elegido (`header.tracker`).
 *
 * Todos viajan como STRING decimal (los porcentajes con 4 decimales, ya en
 * escala 0–100). Cuando el onboarding se pide SIN `?pedido`, el backend
 * devuelve el mismo objeto con ceros en lugar de omitirlo.
 *
 * Ningún componente lo consume todavía; se tipa para no perder la forma del
 * contrato ahora que el backend lo publica.
 */
export interface PickingOnboardingTracker {
  pct_asignado_pedido: string;
  pct_surtido_pedido: string;
  total_prendas_pedido: string;
  total_asignado: string;
  total_surtido: string;
}

/**
 * Encabezado sugerido del onboarding. `fecha_picking_sugerida` y
 * `folio_sugerido_preview` solo vienen poblados con `?pedido`; sin él llegan
 * en `null` (el esqueleto `armar_payload_vacio` del backend conserva el mismo
 * shape a propósito, para que el frontend no dependa de si hubo sugerencia).
 */
export interface PickingOnboardingHeader {
  fecha_picking_sugerida: string | null;
  folio_sugerido_preview: string | null;
  tracker: PickingOnboardingTracker;
}

/**
 * Fila por talla del pedido elegido — el "estado de la verdad" de lo que aún
 * se puede surtir. `cantidad_pendiente = cantidad_pedida - cantidad_ya_asignada`
 * (clampada a 0). El backend devuelve TODAS las tallas del pedido, incluidas
 * las que ya no tienen pendiente (`cantidad_pendiente === "0"`), que la UI
 * muestra deshabilitadas en lugar de ocultarlas.
 */
export interface PickingOnboardingTalla {
  pedido_detalle: number;
  pedido_detalle_talla: number;
  producto: number | null;
  producto_nombre: string | null;
  producto_variante: number | null;
  producto_variante_nombre: string | null;
  talla: number | null;
  talla_nombre: string | null;
  color: number | null;
  color_nombre: string | null;
  cantidad_pedida: string;
  cantidad_ya_asignada: string;
  cantidad_ya_surtida: string;
  cantidad_pendiente: string;
  /**
   * Existencia FÍSICA del par (producto, variante) en el almacén origen,
   * sumada a través de TODAS las ubicaciones del almacén (no de un solo
   * renglón de `Existencia`).
   */
  existencia_fisica: string;
  /**
   * Parte de la física bloqueada por reservas de inventario ACTIVAS.
   *
   * Ya NO crece con cada picking: crear uno dejó de generar reservas, así que
   * hoy solo suma filas históricas (las que quedaron activas antes de ese
   * cambio). Sigue restándose de `existencia_disponible`, por lo que no se
   * puede ignorar, pero no debe describirse al usuario como algo que "otros
   * pickings están apartando ahora".
   */
  existencia_reservada: string;
  /**
   * `existencia_fisica - existencia_reservada` (acotado a 0): lo que de verdad
   * se puede tomar hoy del almacén origen. Es un concepto de STOCK FÍSICO,
   * independiente de `cantidad_pendiente` (que es de cantidades del PEDIDO) —
   * puede ser menor que el pendiente, y ese es justo el caso que la UI acota.
   */
  existencia_disponible: string;
  /**
   * `min(cantidad_pendiente, existencia_disponible)`, acotado a 0 — el techo
   * que el backend ANUNCIA y que su propio `POST` vuelve a validar con el
   * mismo helper (`ExistenciaService.get_existencia_batch`), así que los dos
   * números son el mismo por construcción.
   *
   * OJO: solo es de fiar si el backend resolvió como almacén origen el MISMO
   * que viajará en el `POST`. Sin `?almacen_origen=` el backend elige un
   * candidato por su cuenta (el de menor pk de la sucursal, excluyendo
   * APARTADOS), que puede no ser ese — ver `almacen_origen` en
   * `PickingOnboardingDetailData` y la comprobación en `usePickingStep2Form`.
   */
  maximo_picking_permitido: string;
  /**
   * Línea de MUESTRA: se surte por su SKU de muestra (`sku_muestra`, de la
   * `variante_produccion`), no por producto/variante de catálogo. Su
   * existencia es la de ese SKU en el almacén origen. Opcionales: un backend
   * anterior no los trae.
   */
  es_muestra?: boolean;
  sku_muestra?: string | null;
  variante_produccion?: number | null;
  /**
   * Códigos de la prenda, para mostrarlos y para reconocerla con el scanner.
   * Opcionales hasta que el onboarding los mande.
   */
  producto_variante_sku?: string | null;
  producto_codigo?: string | null;
  producto_cod_proscai?: string | null;
  /**
   * SKU de modelo/color (sin talla) de la VARIANTE que se surte en la fila
   * (EC-1093): concuerda con `producto_variante_sku` y `color_nombre`. `null` en
   * muestras, sin variante o si el backend no lo puede armar; opcional para
   * tolerar un backend anterior.
   */
  sku_base?: string | null;
  /**
   * Servicios que lleva la partida (BORDADO, REFLEJANTE, CORTE_MANGA), nucleo-erp#1593.
   * Con `?programacion_destino=` el backend ya devuelve solo las tallas de ese servicio.
   */
  servicios?: string[];
  /** Lo que trae impreso la etiqueta (EAN/código de barras), si es distinto del SKU. */
  codigo_barras?: string | null;
}

/**
 * Catálogos del Paso 1 (`GET /wms/pickings/onboarding/?vista=catalogos`,
 * EC-1097): todo menos la lista de pedidos, que se elige con búsqueda en
 * servidor en `onboarding/pedidos/` (`PickingPedidoSelectorRow`).
 *
 * Cada lista tiene un tope (100 operadores y 100 por lista de almacenes) y su
 * bandera `*_truncado` dice si el backend cortó (EC-987). No hay búsqueda en
 * servidor para ellas: el Paso 1 avisa del recorte. Solo trae almacenes
 * `ACTIVO` (#1539); origen y destino se filtran por su flag ANTES del tope, cada
 * uno con su bandera. La respuesta trae además `header`, `pedido` (`null`) y
 * `picking_detalle` (`[]`), que el Paso 1 no lee.
 */
export interface PickingOnboardingCatalogData {
  operadores: PickingOnboardingOperador[];
  operadores_truncado: boolean;
  /**
   * Catálogo general de almacenes. Para poblar un selector hay que usar
   * `almacenes_origen` / `almacenes_destino`: esta lista incluye almacenes sin
   * el flag que el `POST` exige.
   */
  almacenes: PickingOnboardingAlmacenOpcion[];
  almacenes_truncado: boolean;
  /**
   * Candidatos a ORIGEN (`permite_salida`). Acotados a las sucursales del
   * USUARIO, no a la del pedido: el Paso 1 los filtra otra vez
   * (`getOrigenOptions`).
   */
  almacenes_origen: PickingOnboardingAlmacenOpcion[];
  almacenes_origen_truncado: boolean;
  /**
   * Candidatos a DESTINO (`permite_entrada`). Mismo alcance que el origen y
   * pueden incluir el origen elegido: el Paso 1 los filtra otra vez
   * (`getDestinoOptions`).
   */
  almacenes_destino: PickingOnboardingAlmacenOpcion[];
  almacenes_destino_truncado: boolean;
}

/**
 * Paso 2 (`?pedido=&almacen_origen=&almacen_destino=&vista=detalle`, EC-987):
 * solo lo del pedido, sin los catálogos del Paso 1.
 */
export interface PickingOnboardingDetailData {
  /**
   * Almacén ORIGEN contra el que el backend calculó `existencia_*` de cada
   * talla: eco del `?almacen_origen=` enviado o, sin él, la SUGERENCIA del
   * backend (el `ACTIVO` con `permite_salida` de menor id de la sucursal del
   * pedido, nunca APARTADOS ni el destino; `null` si no hay). El Paso 1 la usa
   * para preseleccionar el origen. Un id sin acceso o inactivo es un 400 con
   * la clave `almacen_origen`.
   */
  almacen_origen: PickingOnboardingAlmacen | null;
  /**
   * Eco del `?almacen_destino=` enviado o, sin él, el destino sugerido. Un id
   * sin acceso o inactivo es un 400 con la clave `almacen_destino`.
   */
  almacen_destino: PickingOnboardingAlmacen | null;
  /** Encabezado sugerido + KPIs de surtido del pedido. */
  header: PickingOnboardingHeader;
  pedido: PickingOnboardingPedido | null;
  picking_detalle: PickingOnboardingTalla[];
}
