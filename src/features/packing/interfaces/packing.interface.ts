import type { WmsCancellationFields } from "@/src/features/wms-cancellations/interfaces/wms-cancellation.interface";
import type { PedidoVinculado } from "@/src/features/orders/interfaces/pedido-vinculado.interface";

/**
 * Contratos del endpoint de packing (`/wms/packings/`).
 *
 * `Packing` es el registro de empaque de mercancía YA recolectada por un
 * `Picking` — se ancla a un picking (no directamente a un pedido):
 * `pedido`/`empresa`/`sucursal`/`operador` son copias denormalizadas del
 * picking origen, nunca capturadas por el cliente. Un mismo picking puede
 * acumular varios packings (empaques parciales sucesivos).
 *
 * Hoy el backend solo asigna `estado: "PENDIENTE"` — los otros tres valores
 * existen en el modelo pero nada los asigna todavía (no existe endpoint de
 * transición). Crear un packing NO mueve inventario ni cambia el estado del
 * picking origen; el inventario sale al DESPACHAR (`Despacho` crea la SALIDA).
 * Solo se empaca un picking cuyas prendas ya están en EMBARQUE (nucleo-erp#1842;
 * se mueve desde el detalle del picking, `trasladar/`): con otro, el POST
 * responde 400 `{"picking": "El picking X está en Y; trasládalo a EMBARQUE
 * para empacarlo."}` (lo muestra `parsePackingError`).
 *
 * Los nombres de campo se conservan en español, tal cual el contrato del API.
 */

/**
 * Estatus posibles de un `Packing` (y, por el mismo enum en el backend, de
 * cada línea de `PackingDetalle`). A diferencia de `PickingEstado`, aquí los
 * valores van en MAYÚSCULAS. Hoy solo se ha visto `"PENDIENTE"` en datos
 * reales — los otros tres se cubren desde ahora (ver
 * `constants/packingStatus.ts`).
 */
export type PackingEstado =
  | "PENDIENTE"
  | "ENVIADO_PARCIAL"
  | "ENVIADO"
  | "EN_PROCESO"
  | "COMPLETADO"
  | "CANCELADO";

/** Envío en el que salió (parte de) un embarque, nucleo-erp#1615. El envío no tiene folio. */
export interface PackingDespacho {
  id: number;
  guia: string;
  guias?: { caja: number; caja_numero: number | null; guia: string }[];
}

/**
 * Renglón de detalle del packing, tal cual viaja embebido en
 * `Packing.packing_detalle` (solo en el detalle por id: la fila del listado,
 * `PackingListItem`, no lo trae). Solo uno de `producto`/`producto_variante` viene
 * no-nulo por línea (y su `_nombre` correspondiente) — mismo patrón que
 * `PickingDetalleLine`.
 *
 * `talla_id` sigue tipado como opcional por las respuestas anteriores a
 * EC-882, que omitían la clave (`SkipField`) cuando faltaba la cadena
 * `picking_detalle.pedido_detalle_talla.variante`. Desde EC-882 el backend la
 * manda siempre, igual que `talla_nombre`, leída de la variante surtida (o de la
 * talla del pedido si la línea no tiene variante).
 */
export interface PackingDetalleLine {
  id: number;
  packing: number;
  caja: number | null;
  caja_numero: number | null;
  picking_detalle: number;
  cantidad_empacada: string;
  estado: PackingEstado;
  observaciones: string | null;
  producto: number | null;
  producto_nombre: string | null;
  producto_variante: number | null;
  producto_variante_nombre: string | null;
  pedido_detalle: number | null;
  pedido_detalle_talla: number | null;
  talla_id?: number | null;
  talla_nombre: string | null;
  /** Variante de muestra de su `picking_detalle` y su SKU (EC-882). */
  variante_produccion?: number | null;
  sku_muestra?: string | null;
  /**
   * SKU, color y talla de la variante surtida en la línea (EC-882): la de
   * catálogo (`producto_variante`) o, si no hay, la de muestra
   * (`variante_produccion`). Una línea sin ninguna de las dos trae `sku` y
   * `color_*` en `null`. Opcionales en el tipo, como `cliente?` en EC-857: una respuesta sin la clave
   * (anterior a EC-882) no debe leerse como "sin dato"; el PDF omite la columna.
   */
  sku?: string | null;
  color_id?: number | null;
  color_nombre?: string | null;
  cantidad_asignada: string;
  cantidad_solicitada: string;
  cantidad_surtida: string;
  ubicacion: number | null;
  ubicacion_nombre: string | null;
}

/** Caja de un embarque, tal como la devuelve la lectura del packing. */
export interface PackingCaja {
  id?: number;
  numero: number;
  peso: string | null;
  largo?: string | null;
  ancho?: string | null;
  alto?: string | null;
}

/**
 * Detalle de un embarque (`GET /wms/packings/{id}/`, y la respuesta del alta y
 * de `cancelar/`). `empresa`/`sucursal` viajan como ids crudos, sin `_nombre`
 * resuelto (a diferencia de todos los demás FK de esta forma) — no se intenta
 * mostrar su nombre en la UI.
 */
export interface Packing extends WmsCancellationFields {
  id: number;
  folio: string;
  estado: PackingEstado;
  numero_cajas: number;
  peso_total: string;
  /** m³, decimal con 6 posiciones ("0.036400", nucleo-erp#1499). Lo calcula el backend con las cajas. */
  volumen_total: string;
  observaciones: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  created_at: string;
  updated_at: string;
  empresa: number;
  sucursal: number;
  pedido: number;
  pedido_folio: string | null;
  /** Pedido con su cliente (EC-882), misma forma que en picking y en Producción. */
  pedido_vinculado?: PedidoVinculado;
  picking: number;
  picking_folio: string;
  picking_estado: string;
  picking_almacen: number;
  picking_almacen_nombre: string | null;
  /**
   * Almacén donde se empacó: el actual del surtido al crear el embarque; lo fija
   * el backend y no cambia (nucleo-erp#1852). `picking_almacen*` es otra cosa: el
   * almacén del surtido (su origen o el último al que se trasladó). `null` en
   * embarques cancelados antes de existir el campo o anteriores al 14-nov-2026.
   */
  almacen_empaque: number | null;
  almacen_empaque_nombre: string | null;
  operador: number;
  operador_nombre: string;
  usuario: number;
  usuario_nombre: string;
  packing_detalle: PackingDetalleLine[];
  /** Cajas del embarque. Ausente en embarques anteriores al empaque por cajas. */
  cajas?: PackingCaja[];
  /** Envíos del embarque (solo `?vista=lista`), nucleo-erp#1615. */
  despachos?: PackingDespacho[];
}

/**
 * Fila ligera de `GET /wms/packings/?vista=lista` (nucleo-erp#1509): sin
 * renglones, cajas ni datos de cancelación, y con el total de `piezas`.
 */
export interface PackingListItem
  extends Pick<
    Packing,
    | "id"
    | "folio"
    | "picking_folio"
    | "pedido"
    | "pedido_folio"
    | "pedido_vinculado"
    | "estado"
    | "numero_cajas"
    | "peso_total"
    | "operador_nombre"
    | "created_at"
    | "despachos"
  > {
  /** Σ `cantidad_empacada`, como número; los cancelados conservan la suya. */
  piezas: number;
}

/** `GET /wms/packings/kpis/`: todos los embarques visibles, sin cancelados. */
export interface PackingsKpis {
  generado_en: string;
  /** Renglones con `cantidad_empacada > 0`. */
  total_lineas_empacadas: number;
  total_cajas: number;
  /** Kilogramos, decimal como texto. */
  peso_total: string;
}

/**
 * Una línea de `packing_detalle` a enviar en la creación (distinta de
 * `PackingDetalleLine`, la forma de LECTURA del detalle, y de
 * `PackingOnboardingLine`, la forma candidata del onboarding — las tres
 * comparten el nombre `packing_detalle` en sus respectivos endpoints pero son
 * shapes distintos, por eso se tipan por separado). Solo `picking_detalle` +
 * `cantidad_empacada` son necesarios; `pedido_detalle_talla` NO viaja aquí —
 * es informativo en el onboarding, no parte de lo que se envía.
 */
export interface CreatePackingDetalleLine {
  picking_detalle: number;
  cantidad_empacada: string;
  observaciones?: string;
}

/**
 * Cuerpo de `POST /wms/packings/` (idéntico a `POST .../onboarding/`).
 *
 * `operador`, `empresa`, `sucursal`, `pedido`, `folio`, `usuario` y `estado`
 * los resuelve el backend a partir del `picking` elegido — por eso NO forman
 * parte de este tipo (mismo criterio que `CreatePickingPayload`, que ya
 * excluye los campos que el backend deriva).
 *
 * `numero_cajas`/`peso_total`/`volumen_total`/`fecha_inicio`/`fecha_fin`/
 * `observaciones` son opcionales en el backend (todos tienen default o
 * admiten `null`). `fecha_inicio`/`fecha_fin` se tipan por completitud del
 * contrato — igual que `fecha_limite` en `CreatePickingPayload`, el
 * formulario actual no los captura.
 */
export interface CreatePackingPayload {
  picking: number;
  numero_cajas?: number;
  peso_total?: string;
  volumen_total?: string;
  fecha_inicio?: string | null;
  fecha_fin?: string | null;
  observaciones?: string;
  /** Formato anterior (total por línea). Sin uso desde el empaque por cajas. */
  packing_detalle?: CreatePackingDetalleLine[];
  /** Qué lleva cada caja; el backend deriva `numero_cajas`, peso y líneas. */
  cajas?: CreatePackingCaja[];
}

export interface CreatePackingCaja {
  numero: number;
  peso?: string;
  largo?: string;
  ancho?: string;
  alto?: string;
  contenido: { picking_detalle: number; cantidad: string }[];
}
