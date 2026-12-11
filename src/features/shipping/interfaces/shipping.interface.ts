import type { WmsCancellationFields } from "@/src/features/wms-cancellations/interfaces/wms-cancellation.interface";
/**
 * Contratos del endpoint de despacho (`/wms/despachos/`).
 *
 * `Despacho` es el modelo más delgado de toda la cadena WMS: solo dos FK
 * (`packing`, `envio`) más líneas `despacho_detalle` que referencian
 * `packing_detalle` sin cantidad, folio, estado ni timestamps propios.
 * Representa "estas cajas se entregaron a este transportista para este
 * envío". Al crearse, el backend saca lo despachado del inventario: un
 * `MovimientoInventario` SALIDA ligado al pedido, desde el almacén donde está
 * hoy el picking (EMBARQUE desde nucleo-erp#1842; los packings creados antes en APARTADOS se despachan desde APARTADOS), que descuenta `Existencia` y se costea
 * al promedio. La respuesta del despacho no cambia de forma por eso.
 *
 * Los nombres de campo se conservan en español, tal cual el contrato del API.
 */

/**
 * Renglón de detalle del despacho, tal cual viaja embebido en
 * `Despacho.despacho_detalle` (`DespachoDetalleReadSerializer`). Solo viene en
 * el detalle por id: la fila del listado (`ShipmentListItem`) no lo trae.
 * `DespachoDetalle` en sí solo tiene `id`/`despacho`/
 * `packing_detalle` como columnas propias; todo lo demás lo resuelve el
 * serializer atravesando la cadena `packing_detalle → picking_detalle → ...`.
 *
 * CORRECCIÓN sobre la tipificación de la tarea de listado anterior: esa
 * versión omitía `picking_detalle`, `pedido_detalle`, `pedido_detalle_talla`,
 * `ubicacion`/`ubicacion_nombre`, `caja`/`caja_numero` y `estado` — los ocho
 * SÍ viajan en la respuesta real del backend (confirmado leyendo
 * `DespachoDetalleReadSerializer` en el checkout de `nucleo-erp`), y hacían
 * falta para el diálogo de detalle de esta tarea. Mismo tipo de corrección
 * que ya tuvo la interfaz de línea de detalle de Picking en esta misma etapa.
 *
 * `talla_id`/`color_id` son OPCIONALES de verdad (la clave puede faltar por
 * completo, no solo venir `null`): su origen en el backend es una cadena de
 * atributos con varios saltos hasta `pedido_detalle_talla` SIN `default` — si
 * `pedido_detalle_talla` es `null`, DRF revienta la cadena a medio camino y
 * omite la clave (`SkipField`) en vez de serializar `null`. Mismo patrón que
 * `talla_id` en `PackingDetalleLine`.
 *
 * `pedido_detalle_talla` NO tiene este problema pese a originarse en la misma
 * FK nullable: a diferencia de `talla_id`/`color_id` (que atraviesan el
 * OBJETO `pedido_detalle_talla`), este campo lee directamente su `_id` — un
 * acceso que Django resuelve a `None` sin lanzar excepción, así que SIEMPRE
 * viaja como clave (posiblemente `null`), nunca se omite.
 *
 * `picking_detalle`/`pedido_detalle` son FK requeridas en el modelo de origen
 * (`PickingDetalle.picking`/`PickingDetalle.pedido_detalle`) — siempre
 * presentes, nunca `null`.
 *
 * `caja`/`caja_numero` reflejan el mismo hueco ya documentado en
 * `PackingDetalleLine`: `PackingDetalle.caja` es una FK nullable sin backend
 * que la asigne hoy, así que en la práctica ambos siempre llegan `null`.
 */
export interface ShipmentDetalleLine {
  id: number;
  despacho: number;
  packing_detalle: number;
  picking_detalle: number;
  pedido_detalle: number;
  pedido_detalle_talla: number | null;
  producto: number | null;
  producto_nombre: string | null;
  producto_variante: number | null;
  producto_variante_nombre: string | null;
  talla_id?: number;
  talla_nombre: string | null;
  color_id?: number;
  color_nombre: string | null;
  ubicacion: number | null;
  ubicacion_nombre: string | null;
  caja: number | null;
  caja_numero: number | null;
  cantidad_empacada: string;
  estado: string;
}

/**
 * Detalle de un despacho (`GET /wms/despachos/{id}/`, y la respuesta del alta,
 * de `cancelar/` y de `entregar/`).
 *
 * No existe un folio nativo de `Despacho` — `packing_folio` (heredado) es el
 * único identificador con trazabilidad real, por eso se usa como columna
 * principal en el listado en vez de un folio propio inexistente.
 *
 * `envio_transportista_nombre` siempre viaja `null`: `Transportista` no tiene
 * campo de nombre en el modelo actual, así que este campo nunca resuelve a un
 * valor real sin importar los datos — no es un hueco a resolver en el
 * frontend.
 *
 * `envio`/`envio_transportista` son genuinamente `null` cuando el despacho se
 * registró sin envío — el camino que toma hoy todo despacho creado desde este
 * frontend, que no tiene forma de elegir un transportista (ver
 * `CreateShipmentPayload`). No es un hueco de datos a resolver, es el estado
 * real de la mayoría de los despachos.
 */
/**
 * Estado del despacho (nucleo-erp #1348). Los anteriores a la migración quedaron
 * `ACTIVO`. Uno `CANCELADO` devolvió sus prendas al almacén (ENTRADA que espeja
 * su SALIDA) y ya no cuenta como despachado.
 */
export type ShipmentEstado = "ACTIVO" | "CANCELADO";

export interface Shipment extends WmsCancellationFields {
  id: number;
  estado: ShipmentEstado;
  packing: number;
  envio: number | null;
  /** Texto libre capturado al registrar; `""` cuando se registró sin guía. */
  guia: string;
  /** Guía de cada caja (nucleo-erp#1613), ordenadas por número de caja. */
  guias?: ShipmentGuiaCaja[];
  packing_folio: string;
  packing_estado: string;
  pedido: number;
  pedido_folio: string | null;
  cliente: number;
  cliente_nombre: string;
  sucursal: number;
  sucursal_nombre: string;
  envio_transportista: number | null;
  envio_transportista_nombre: string | null;
  /**
   * Cómo salió (nucleo-erp: tipo de envío, paquetería y chofer). Opcionales:
   * los despachos anteriores llegan en `null`.
   */
  tipo_envio?: "PAQUETERIA" | "LOCAL" | null;
  tipo_envio_display?: string | null;
  paqueteria?: string | null;
  paqueteria_display?: string | null;
  chofer?: number | null;
  chofer_nombre?: string | null;
  /**
   * Cuándo salió y quién lo registró; `null` en los despachos anteriores a
   * que el backend los guardara.
   */
  fecha_creacion?: string | null;
  usuario_nombre?: string | null;
  /**
   * Entrega (nucleo-erp #1361, `POST despachos/{id}/entregar/`): `null` mientras
   * no se registra. Entregar NO cambia `estado` (sigue `ACTIVO`); entregado es
   * `fecha_entrega` no nula (`isShipmentDelivered`). Se registra una vez y ya no
   * se corrige ni se cancela.
   */
  fecha_entrega: string | null;
  /** Usuario que registró la entrega (id), `null` sin entrega. */
  entregado_por: number | null;
  /** Su nombre completo, o su correo; `null` sin entrega (#1432). */
  entregado_por_nombre: string | null;
  /** Quién recibió, texto libre de hasta 150 caracteres; `""` si no se capturó. */
  recibio: string;
  despacho_detalle: ShipmentDetalleLine[];
}

/**
 * Fila ligera de `GET /wms/despachos/?vista=lista` (nucleo-erp#1509): sin
 * renglones, sucursal, entrega completa ni cancelación, y con los totales ya
 * calculados (los cancelados conservan los suyos).
 */
export interface ShipmentListItem
  extends Pick<
    Shipment,
    | "id"
    | "estado"
    | "packing_folio"
    | "fecha_entrega"
    | "fecha_creacion"
    | "usuario_nombre"
    | "pedido"
    | "pedido_folio"
    | "cliente_nombre"
    | "tipo_envio"
    | "paqueteria_display"
    | "guia"
    | "guias"
    | "chofer_nombre"
  > {
  /** Σ `cantidad_empacada`, como número. */
  piezas: number;
  lineas: number;
  /** Cajas distintas; los renglones sin caja no cuentan. */
  cajas: number;
}

/** `GET /wms/despachos/filtros/`: opciones de los filtros de encabezado. */
export interface ShipmentsFiltros {
  mes: { value: string; label: string }[];
  clientes: { id: number; nombre: string }[];
  transportes: { value: string; label: string }[];
}

/** Cuerpo de `POST /wms/despachos/{id}/entregar/`: ambos opcionales en el backend. */
export interface DeliverShipmentPayload {
  /** Quién recibió; se omite si va vacío. */
  recibio?: string;
  /** Datetime ISO con offset; sin él, el backend usa la hora actual. No futura. */
  fecha_entrega?: string;
}

/**
 * Una línea de `despacho_detalle` a ENVIAR en la creación. `packing_detalle`
 * es el ÚNICO campo que el serializer acepta por línea: no hay cantidad
 * (despachar es binario por línea), ni caja, ni observaciones.
 *
 * Distinta de `ShipmentDetalleLine` (forma de LECTURA del detalle) y de
 * `ShipmentOnboardingLine` (forma CANDIDATA del onboarding) — las tres viven
 * bajo la clave `despacho_detalle` en sus respectivos endpoints pero son
 * shapes distintos, por eso se tipan por separado.
 */
export interface CreateShipmentDetalleLine {
  packing_detalle: number;
}

/**
 * Cuerpo de `POST /wms/despachos/` (idéntico a `POST .../onboarding/`).
 *
 * `envio` NO forma parte de este tipo, a propósito. Es nullable en el backend
 * desde la migración `0010_alter_despacho_envio`. Un `Envio` se puede crear
 * por API (`POST /logistica/envios/`), pero exige un `transportista` y
 * `Transportista` no tiene nombre ni endpoint de catálogo, así que no hay nada
 * que elegir en la UI; se OMITE del body en vez de mandarse como `null` explícito
 * (ambas rutas son equivalentes para el backend, omitir es la más limpia).
 *
 * Consecuencia a tener presente: como tampoco existe `PATCH`/`PUT` sobre
 * `Despacho`, un despacho creado sin envío NO puede recibir uno después por
 * API, y lo mismo vale para `guia`. Por eso el formulario captura la guía
 * aquí y, si va vacía, pide confirmación antes de registrar (ver
 * `ShippingCreateForm`).
 *
 * `empresa`/`sucursal`/`pedido`/`cliente` los deriva el backend del `packing`
 * elegido — mismo criterio que `CreatePackingPayload`.
 */
export interface CreateShipmentPayload {
  packing: number;
  /** Obligatoria por paquetería; hasta 100 caracteres. */
  guia?: string;
  tipo_envio: "PAQUETERIA" | "LOCAL";
  /** Obligatoria cuando `tipo_envio` es PAQUETERIA. */
  paqueteria?: string;
  /** Empleado chofer (catálogo `choferes` del onboarding); obligatorio si es LOCAL. */
  chofer?: number;
  despacho_detalle: CreateShipmentDetalleLine[];
}

/** Guía de una caja del envío. */
export interface ShipmentGuiaCaja {
  caja: number;
  caja_numero: number | null;
  guia: string;
}
