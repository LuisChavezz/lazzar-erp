import type { DocumentCancellationFields } from "@/src/features/document-cancellation/interfaces/document-cancellation.interface";
import type { WorkOrderProgramado } from "@/src/interfaces/work-order-programado.interface";
import type { PedidoVinculado } from "@/src/features/orders/interfaces/pedido-vinculado.interface";

/**
 * Contratos del endpoint REAL de órdenes de bordado
 * (`/produccion/orden-bordado/`).
 *
 * Es la única definición de `EmbroideryOrder`: la maqueta con
 * `@faker-js/faker` que convivía aquí ya se retiró.
 *
 * Los nombres de campo se conservan en español, tal cual el contrato del API.
 */

/**
 * Estatus de una orden de bordado (`OrdenesBordado.EstatusBordado`, enteros
 * 1-8). Los 8 se tipan igual, para que empezar a usarlos no requiera tocar el
 * frontend (mismo criterio que `PackingEstado`).
 *
 *  1 Sin trabajar (default) · 2 Programado · 3 Ponchado · 4 Arreglo ·
 *  5 Bordando · 6 Detenido · 7 Finalizado · 8 Cancelado
 *
 * OJO — los enteros se RESIGNIFICARON: el enum anterior era
 * `1 Pendiente · 2 Preparación · 3 Bordando · 4 Revisión · 5 Completado ·
 * 6 Detenido · 7 Cancelado`, y la migración `0030` remapeó los datos
 * existentes (`3→5`, `4→6`, `5→7`, `7→8`). Cualquier código, comentario o
 * prueba que siga leyendo un entero con su significado viejo está mal: el 5,
 * que antes era el terminal "Completado", hoy es "Bordando" —una orden en
 * pleno proceso—.
 *
 * El 8 es un valor de SALIDA histórica: recoge los cancelados del enum
 * anterior. Se tipa y se rotula para pintarlo, pero el selector de la ficha no
 * lo ofrece como destino (ver `HIDDEN_DESTINATIONS`).
 */
export type EmbroideryOrderStatus = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

/**
 * Proveedor externo resuelto — `proveedor_display` de la orden.
 *
 * Es un CHIP: el backend lo arma a mano (`get_proveedor_display`) con los nueve
 * datos de contacto del `terceros.Proveedor`, para no obligar a una segunda
 * petición al catálogo solo para rotular la orden. Todos salvo `id`/`nombre`
 * salen de `getattr(prov, …, None)`, así que pueden llegar `null`.
 *
 * `tipo` es el `TipoProveedor` del backend (`"General"`, `"Compras"`,
 * `"Produccion"`…), un string libre desde la óptica del frontend: no se tipa
 * como unión porque el catálogo de choices lo decide el backend y una unión
 * cerrada rompería al añadir uno.
 */
/**
 * Técnica de bordado ya rotulada por el backend
 * (`tipos_servicio_display_list` de Ventas): la clave del enum más su etiqueta
 * en español, con acentos. La UI pinta `label` y usa `value` de llave — nunca
 * traduce en el cliente.
 *
 * Viaja en dos respuestas distintas con la misma forma: el detalle de la orden
 * (`EmbroideryOrderDetailLine`) y el catálogo de alta
 * (`EmbroideryOnboardingDetalle`), de ahí que sea un tipo con nombre y no dos
 * literales sueltos.
 */
export interface TipoServicioDisplay {
  value: string;
  label: string;
}

export interface ProveedorDisplay {
  id: number;
  codigo: string | null;
  nombre: string;
  razon_social: string | null;
  tipo: string | null;
  rfc: string | null;
  email: string | null;
  telefono: string | null;
  contacto_principal: string | null;
}

/**
 * Renglón de `detalles`, embebido en cada orden del listado (el backend usa el
 * mismo `OrdenBordadoSerializer` para listado y detalle). Se tipa completo
 * aunque este listado no lo pinte todavía: el diálogo de detalle —tarea
 * siguiente— lo reutiliza tal cual.
 *
 * En las órdenes creadas desde este módulo `posicion_bordado`/`color_nombre`
 * llegan `null` y `colores_hilo`/`puntadas` llegan `0`: nada los captura
 * todavía. `cantidad` es un `FloatField`, o sea un NÚMERO en el JSON (no el
 * string decimal habitual de los campos de inventario).
 */
export interface EmbroideryOrderLine {
  id: number;
  /** FK a la orden de bordado contenedora (`OrdenesBordado.id`). */
  ob: number;
  pedido_detalle: number;
  /** `null` en un renglón de MUESTRA con SKU, sin producto de catálogo. */
  producto: number | null;
  /**
   * Se OMITE (no llega en `null`) en un renglón sin producto: es
   * `CharField(source='producto.nombre')`. Rotular con `workOrderGarmentLabel`.
   */
  producto_nombre?: string | null;
  /**
   * Nombre de la MUESTRA en un renglón sin producto. Hoy el detalle NO lo manda
   * (pedido al backend tras EC-963); opcional para usarlo en cuanto llegue.
   */
  producto_nombre_externo?: string | null;
  talla: number | null;
  talla_nombre: string | null;
  color: number | null;
  /**
   * OPCIONAL: es `CharField(source='color.nombre')`, y DRF OMITE la clave (no
   * la manda en `null`) cuando el renglón no tiene color. Mismo caso que en la
   * orden de reflejante (EC-857).
   */
  color_nombre?: string | null;
  cantidad: number;
  posicion_bordado: string | null;
  colores_hilo: number;
  puntadas: number;
}

/**
 * Renglón de `GET /produccion/orden-bordado/` (listado).
 *
 * `empresa`, `sucursal` y `usuario_asignado` viajan como ids crudos, PERO el
 * backend acompaña cada uno con su nombre ya resuelto
 * (`empresa_nombre`/`sucursal_nombre`/`usuario_nombre`, vía `source=` y
 * `select_related`, sin N+1). Este archivo afirmaba lo contrario —"sin su
 * `_nombre` resuelto (a diferencia de picking/packing)"—: era falso, los tres
 * llegan desde que existe el endpoint. `fecha_fin` siempre llega `null`
 * (ningún endpoint la fija) y `activo` siempre `true` (el queryset filtra
 * `activo=True`).
 *
 * `folio_bordado` mezcla dos formatos en la misma tabla: `OB-P-00009-2026`
 * (autogenerado al autorizar una cotización) y `2026-OB-00001` (alta manual
 * desde este módulo). Es una definición de negocio pendiente, no un error: se
 * muestra tal cual llega, sin normalizar ni validar.
 */
export interface EmbroideryOrder extends DocumentCancellationFields {
  id: number;
  folio_bordado: string;
  /**
   * Para la vista principal. Opcionales: pedidos al backend; sin ellos la
   * celda muestra "—" (la cantidad cae a la suma de `detalles`).
   */
  /** Fecha de alta del pedido ligado (`YYYY-MM-DD`). */
  fecha_pedido?: string | null;
  /** `fecha_compromiso` del pedido (`YYYY-MM-DD`). */
  fecha_vence?: string | null;
  /** Avance de la orden, misma forma que el detalle (`ResumenAvance`). */
  resumen_avance?: ResumenAvance;
  estatus_bordado: EmbroideryOrderStatus;
  /**
   * Etiqueta ya resuelta de `estatus_bordado`, que el backend devuelve en el
   * listado y en el detalle. Se usa solo como RESPALDO de la etiqueta local
   * (ver `embroideryStatusEntry`): el mapa de este frontend gana para los
   * códigos conocidos —hoy reproduce las etiquetas del enum de Python al pie de
   * la letra, así que ambas coinciden— y este campo solo rotula un código
   * fuera de 1-8, que el mapa local no podría nombrar.
   */
  estatus_bordado_display: string;
  /** `auto_now_add`: es la fecha de ALTA, nunca nula. */
  fecha_inicio: string;
  /** Siempre `null` hoy — ningún endpoint la fija. */
  fecha_fin: string | null;
  observaciones: string | null;
  activo: boolean;
  empresa: number;
  sucursal: number;
  pedido: number;
  /** `Pedido.folio` es nullable: puede llegar `null`. */
  pedido_folio: string | null;
  usuario_asignado: number | null;
  /** `Empresa` no tiene campo `nombre`: su nombre humano es `razon_social`. */
  empresa_nombre: string | null;
  sucursal_nombre: string | null;
  /** `get_full_name()` y, si queda vacío, el email. `null` sin usuario. */
  usuario_nombre: string | null;
  detalles: EmbroideryOrderLine[];

  // ─── Proveedor externo ─────────────────────────────────────────────────
  // FK opcional a `terceros.Proveedor`: documenta que el bordado se
  // subcontrató. `null` NO es "sin capturar" — significa BORDADO INTERNO, que
  // es el caso normal, así que la UI lo rotula como tal y no como un hueco.
  //
  // Los tres campos los declara `OrdenBordadoSerializer`, del que heredan
  // TANTO el listado como el detalle, así que viajan en ambas respuestas —
  // `proveedor_display` incluido, pese a ser el más pesado—. Por eso viven
  // aquí y no en `EmbroideryOrderDetail`.

  /** Id del proveedor, o `null` si el bordado es interno. Editable por PATCH. */
  proveedor: number | null;
  /** `Proveedor.nombre` ya resuelto. `null` cuando no hay proveedor. */
  proveedor_nombre: string | null;
  /** Ficha de contacto del proveedor. `null` cuando no hay proveedor. */
  proveedor_display: ProveedorDisplay | null;

  // ─── Cobertura sobre el pedido ─────────────────────────────────────────
  // Antes SOLO las declaraba `OrdenBordadoListSerializer`, y el `retrieve`
  // por id no las devolvía: el diálogo de detalle tenía que traerlas de la
  // fila del listado que lo abrió, vía una prop `coverage?` aparte —que
  // quedaba `undefined` cuando el id no estaba en la lista cargada (el
  // enlace del 409 de duplicado)—. Ahora `OrdenBordadoRetrieveSerializer`
  // HEREDA de `OrdenBordadoListSerializer` (ver el backend), así que el
  // detalle también las declara con el mismo nombre; `EmbroideryOrderDetail`
  // las hereda de este tipo sin re-declararlas (ver más abajo), y el diálogo
  // las lee de su propia consulta por id, sin prop ni caso especial.
  //
  // El backend las resuelve para la página/orden ENTERA en queries
  // agrupadas (`OrdenBordadoService.cobertura_por_orden`), así que no hay
  // N+1 por fila ni en el listado ni en el detalle.

  /** ¿ESTA orden sola cubre el 100% de lo contratado por el pedido? */
  cobertura_completa: boolean;
  /** Piezas que programa ESTA orden. */
  cantidad_cubierta: number;
  /**
   * Piezas de bordado que contrató el pedido, sumando TODAS sus líneas con
   * bordado — no solo las que toca esta orden. Puede ser `0` (pedido sin
   * líneas de bordado vivas), y en ese caso `cobertura_completa` llega
   * `false`: quien calcule un porcentaje debe protegerse de la división.
   */
  cantidad_contratada: number;
}

/**
 * Fila del listado en MODO SERVIDOR con `ligero=true` (EC-1046/EC-1047): la
 * misma fila sin `detalles`, con `num_partidas` (renglones) en su lugar. El
 * avance (`resumen_avance`) llega ya calculado.
 */
export type EmbroideryOrderListRow = Omit<EmbroideryOrder, "detalles"> & { num_partidas: number };

// ─── Detalle por id (`GET /produccion/orden-bordado/{id}/`) ──────────────────

/**
 * Renglón del DETALLE. Es el del listado MÁS el contexto de parcialidad de su
 * línea y las ubicaciones del bordado.
 *
 * El listado y el detalle dejaron de compartir serializer: el del listado es
 * deliberadamente ligero (no declara `ubicaciones`/`foto`/`notas`/
 * `bordado_config`, que obligaban a re-leer `PedidoDetalleTalla` una vez por
 * renglón), y solo el detalle paga ese costo. Por eso este tipo extiende al
 * otro en vez de sustituirlo.
 *
 * `foto` y `notas` NO se declaran a propósito: el backend los devuelve, pero
 * llegan `null` en el 100% de los registros —su extractor los busca en la raíz
 * del `bordado_config`, donde no están—. La imagen real vive en
 * `ubicaciones[0].imagen`. Tipar campos que nunca traen dato invita a construir
 * UI que jamás se pinta.
 */
export interface EmbroideryOrderDetailLine extends EmbroideryOrderLine {
  /**
   * Piezas contratadas por el pedido en ESTA línea.
   *
   * Los tres son `null` cuando el backend no encuentra la línea en su mapa de
   * parcialidad (la clave es `(pedido_detalle, talla)`, así que un renglón sin
   * talla o cuya talla dejó de llevar bordado no cruza). No es un caso teórico:
   * el serializer devuelve `None` explícitamente en esa rama.
   */
  cantidad_pedido: number | null;
  /** Piezas ya programadas en esta línea por TODAS las OB activas del pedido. */
  cantidad_asignada: number | null;
  /** Saldo de la línea: `cantidad_pedido - cantidad_asignada`. */
  cantidad_pendiente: number | null;
  /**
   * SKU de la variante (producto + color + talla). Opcional: pedido al
   * backend; mientras no llegue no se pinta nada.
   */
  sku?: string | null;
  /**
   * Ubicaciones LEÍDAS EN VIVO de la `PedidoDetalleTalla` de origen: el
   * serializer las resuelve con `(pedido_detalle_id, talla_id)` contra
   * `bordado_config` TAL CUAL ESTÁ HOY, no como estaba al crear la orden.
   * Arreglo, posiblemente vacío (también cuando la talla ya no existe).
   *
   * Para pintar el documento se prefiere `configuracion` (ver abajo); esto es
   * el respaldo. Ver `resolveEmbroideryLineUbicaciones`.
   */
  ubicaciones: EmbroideryOnboardingUbicacion[];
  /**
   * FOTO del `bordado_config` completo al momento de crear la orden
   * (`OrdenBordadoDetalle.configuracion`, migración `0027`).
   *
   * Existe porque los tres escalares del renglón —`posicion_bordado`,
   * `colores_hilo`, `puntadas`— se derivan de `ubicaciones[0]`, así que una
   * línea con varias ubicaciones perdía todas menos la primera. Ahora el
   * renglón guarda el objeto íntegro y esos escalares pasan a ser el atajo, no
   * el único registro.
   *
   * `null` en las órdenes anteriores a la migración: NO se hizo backfill. Por
   * eso quien lo consuma tiene que caer a `ubicaciones` (ver
   * `resolveEmbroideryLineUbicaciones`), nunca asumir que está poblado.
   *
   * El listado NO lo trae: `OrdenBordadoDetalleListSerializer` lo excluye
   * explícitamente para no arrastrar todas las URLs de imagen por renglón.
   */
  configuracion: EmbroideryLineConfiguracion | null;
  /**
   * Técnicas aplicadas a ESTE renglón, en claves del enum
   * (`NUEVO_PONCHADO`, `SERIGRAFIA`, `SUBLIMADO`, `DTF`, `REVELADO`).
   *
   * Solo del DETALLE, a propósito: el serializer del listado no lo redefine, así
   * que ahí sale la columna cruda del modelo —siempre `[]`— y declararlo en
   * `EmbroideryOrderLine` afirmaría del listado algo que no es cierto.
   *
   * De solo lectura: es un `SerializerMethodField` sobre `detalles`, que además
   * es `read_only` en el serializer padre. Un PATCH que lo mande responde 200 y
   * no persiste nada, así que no forma parte de ningún payload.
   *
   * Arreglo SIEMPRE presente, `[]` con toda normalidad: la fuente real es
   * `PedidoDetalleTalla.bordado_config["tipos_servicio"]`, que escribe Ventas, y
   * mientras esa captura no exista en el frontend prácticamente todos los
   * registros llegan vacíos. Vacío no es error.
   */
  tipos_servicio: string[];
  /**
   * Las mismas técnicas ya rotuladas por el backend
   * (`tipos_servicio_display_list`): `[{ value: "SERIGRAFIA", label:
   * "Serigrafía" }]`, con acentos. La UI pinta `label` y usa `value` solo como
   * llave — no se construye un mapa clave→etiqueta en el cliente, que es
   * justamente lo que este campo viene a evitar.
   *
   * OJO: nada que ver con `TipoServicioBordadoLegacy` del backend (Plano / 3D /
   * Chenille / …), el enum single-pick muerto del renglón.
   */
  tipos_servicio_display: TipoServicioDisplay[];
}

/**
 * `bordado_config` completo, tal cual lo capturó la cotización y tal cual lo
 * congela `OrdenBordadoDetalle.configuracion`.
 *
 * Es JSON LIBRE: el backend lo guarda sin normalizar y lee de él más claves de
 * las que aquí se declaran (`posicion`, `colores_hilo`, `puntadas`, al derivar
 * los escalares del renglón). Solo se tipan las dos que el frontend consume o
 * ha visto pobladas en datos reales; ambas opcionales, porque cualquier clave
 * puede faltar.
 */
export interface EmbroideryLineConfiguracion {
  ubicaciones?: EmbroideryOnboardingUbicacion[] | null;
  notas?: string | null;
}

/** Otra OB activa del mismo pedido, tal cual la lista el detalle. */
export interface EmbroideryOrderSibling {
  id: number;
  folio_bordado: string;
  fecha_inicio: string;
}

/**
 * Referencia resuelta del renglón (`OrdenBordadoDetalle`) contra el que se
 * registró un avance — `orden_bordado_detalle_display` del avance.
 *
 * Todos los campos salvo `id` pueden llegar `null`: el backend los arma con
 * `getattr(..., None)`, así que un renglón sin producto/talla/color resuelto
 * deja esos nombres en `null`. `cantidad_programada` es `OrdenBordadoDetalle
 * .cantidad` (piezas que programa ESTE renglón).
 */
export interface OrdenBordadoDetalleDisplay {
  id: number;
  producto_id: number | null;
  producto_nombre: string | null;
  talla_id: number | null;
  talla_nombre: string | null;
  color_id: number | null;
  color_nombre: string | null;
  cantidad_programada: number | null;
  posicion_bordado: string | null;
}

/**
 * Referencia resuelta de la `PedidoDetalleTalla` que el backend autovincula al
 * avance — `pedido_detalle_talla_display`. Nullable salvo `id`, por la misma
 * razón que `OrdenBordadoDetalleDisplay`.
 */
export interface PedidoDetalleTallaDisplay {
  id: number;
  pedido_detalle_id: number | null;
  talla_id: number | null;
  talla_nombre: string | null;
  cantidad_pedido: number | null;
}

/**
 * Registro de avance de bordado (`GET /produccion/bordado-avances/`, embebido
 * en el detalle de la orden como `avances`). Cada renglón documenta cuántas
 * piezas y puntadas se bordaron en un momento dado.
 *
 * `usuario` viaja como id crudo y `usuario_nombre` ya resuelto por el backend.
 * `usuario` NO se envía al crear un avance: el backend lo inyecta con el
 * usuario autenticado.
 *
 * El avance se captura POR OB desde EC-491 (backend PR #501):
 * `orden_bordado_detalle` y `pedido_detalle_talla` —y sus `_display`— son de
 * SOLO LECTURA y llegan `null` en todo avance nuevo. Solo los avances del
 * seguimiento por talla anterior los traen poblados; se conservan nullable
 * porque el backend los sigue devolviendo, pero el frontend ya no los pinta.
 */
export interface BordadoAvance {
  id: number;
  fecha: string;
  usuario: number;
  usuario_nombre: string;
  orden_bordado_detalle: number | null;
  orden_bordado_detalle_display: OrdenBordadoDetalleDisplay | null;
  pedido_detalle_talla: number | null;
  pedido_detalle_talla_display: PedidoDetalleTallaDisplay | null;
  cantidad_bordada: number;
  /**
   * Puntadas que lleva UNA pieza. Es lo único que se captura hoy; de aquí sale
   * `puntadas_total`. `0` en los avances anteriores a este seguimiento.
   */
  puntadas_por_pieza: number;
  /**
   * Contador manual de la máquina, el campo ORIGINAL de este modelo. Ya no se
   * captura —el formulario pide puntadas por pieza—, pero el backend lo sigue
   * devolviendo y los avances antiguos son los únicos que lo traen poblado.
   */
  puntadas_realizadas: number;
  /**
   * `puntadas_por_pieza × cantidad_bordada`, calculado POR EL BACKEND en
   * `perform_create`: pisa lo que mande el cliente cuando
   * `puntadas_por_pieza > 0`, y respeta el valor enviado solo en la ruta legacy
   * (`por_pieza = 0`). Por eso no viaja en `CreateAvancePayload`.
   */
  puntadas_total: number;
  comentario: string | null;
}

/**
 * Aporte de un operador a un renglón, dentro de `ResumenAvancePorDetalle
 * .operadores`. `usuario_nombre` es `get_full_name()` o, si queda vacío, el
 * email.
 */
export interface ResumenOperador {
  usuario_id: number;
  usuario_nombre: string;
  cantidad_bordada: number;
  /** Contador manual heredado; ver `BordadoAvance.puntadas_realizadas`. */
  puntadas_realizadas: number;
  /** Suma de `puntadas_total` de los avances de este operador. */
  puntadas_total: number;
  /**
   * Promedio PONDERADO por piezas de `puntadas_por_pieza`
   * (`Σ por_pieza × cantidad / Σ cantidad`), ya redondeado a entero por el
   * backend. `0` cuando ningún avance lo trae capturado.
   */
  puntadas_por_pieza_promedio: number;
}

/**
 * Desglose de avance POR RENGLÓN (talla/SKU) de la orden — cada entrada de
 * `ResumenAvance.por_detalle`.
 *
 * `orden_bordado_detalle_id === null` es la fila LEGACY: agrupa los avances
 * antiguos sin renglón asignado. En ese caso el backend fija
 * `producto_nombre = "Sin talla/SKU asignado (registro antiguo)"` y el resto de
 * los identificadores en `null`; `cantidad_programada`/`puntadas_presupuesto`
 * llegan en 0 (no hay renglón que presupueste). Los demás nombres son nullable
 * por la misma razón que los display.
 *
 * Desde la captura por OB (EC-491) los avances nuevos caen en una fila sin
 * renglón rotulada "Avance de la OB (sin talla)" y medida contra el
 * `cantidad_programada` TOTAL de la orden. El backend sigue devolviendo este
 * desglose, por eso se tipa, pero el frontend ya no lo pinta: el resumen usa
 * solo los totales de `ResumenAvance`.
 */
export interface ResumenAvancePorDetalle {
  orden_bordado_detalle_id: number | null;
  producto_id: number | null;
  producto_nombre: string | null;
  talla_id: number | null;
  talla_nombre: string | null;
  color_id: number | null;
  color_nombre: string | null;
  posicion_bordado: string | null;
  cantidad_programada: number;
  puntadas_presupuesto: number;
  cantidad_bordada: number;
  /** Contador manual heredado; ver `BordadoAvance.puntadas_realizadas`. */
  puntadas_realizadas: number;
  /** Suma de `puntadas_total` de los avances de este renglón. */
  puntadas_total: number;
  /** Promedio ponderado de `puntadas_por_pieza` en este renglón. */
  puntadas_por_pieza_promedio: number;
  /** Avance del renglón en PIEZAS: `cantidad_bordada / cantidad_programada`. */
  porcentaje_avance: number;
  /**
   * Avance del renglón en PUNTADAS: `puntadas_total / puntadas_presupuesto`,
   * ya en % y con 2 decimales. Siempre presente; el backend devuelve `0.0`
   * cuando el presupuesto es 0 —el caso de la fila legacy, que no tiene
   * renglón que presupueste—, así que NO se recalcula ni se sustituye aquí.
   */
  puntadas_porcentaje_avance: number;
  operadores: ResumenOperador[];
}

/**
 * Resumen agregado del avance de la orden (`resumen_avance` en el detalle):
 * lo programado frente a lo bordado, en piezas y en puntadas, con el
 * porcentaje ya calculado por el backend. `por_detalle` abre ese total por
 * renglón (talla/SKU) e incluye los operadores que aportaron a cada uno.
 */
export interface ResumenAvance {
  cantidad_programada: number;
  cantidad_bordada_total: number;
  puntadas_presupuesto: number;
  /** Contador manual heredado; ver `BordadoAvance.puntadas_realizadas`. */
  puntadas_realizadas: number;
  /** Puntadas efectivamente bordadas: Σ `puntadas_total` de los avances. */
  puntadas_total: number;
  /** Promedio ponderado de `puntadas_por_pieza` en toda la orden. */
  puntadas_por_pieza_promedio: number;
  /** Avance global en PIEZAS: `cantidad_bordada_total / cantidad_programada`. */
  porcentaje_avance: number;
  /**
   * Avance global en PUNTADAS: `puntadas_total / puntadas_presupuesto`, ya en %
   * y con 2 decimales. Siempre presente —también en la rama "sin avances"—, y
   * `0.0` cuando el presupuesto es 0. Métrica ADICIONAL: no sustituye a
   * `porcentaje_avance`, que sigue siendo el avance en piezas.
   */
  puntadas_porcentaje_avance: number;
  por_detalle: ResumenAvancePorDetalle[];
}

/**
 * Respuesta de `GET /produccion/orden-bordado/{id}/`.
 *
 * Es efectivamente un superconjunto del listado: mismo encabezado —incluida
 * la cobertura (`cobertura_completa`/`cantidad_cubierta`/
 * `cantidad_contratada`), heredada de `EmbroideryOrder` sin re-declararla—,
 * más los campos propios del detalle de abajo y un `detalles` más rico
 * por renglón (parcialidad + ubicaciones, en vez del renglón ligero del
 * listado).
 */
export interface EmbroideryOrderDetail extends Omit<EmbroideryOrder, "detalles"> {
  detalles: EmbroideryOrderDetailLine[];
  /** Máquina bordadora asignada a la orden. `null` mientras no se asigne. */
  maquina_asignada: string | null;
  /** Historial de avances de bordado registrados contra esta orden. */
  avances: BordadoAvance[];
  /** Resumen agregado de lo programado vs. lo bordado. */
  resumen_avance: ResumenAvance;
  /** Las demás OB activas del mismo pedido. Vacío si esta es la única. */
  otras_ordenes_del_pedido: EmbroideryOrderSibling[];
  /**
   * El pedido madre en la forma `{id, folio}` que consume un enlace, SOLO en el
   * detalle (`OrdenBordadoRetrieveSerializer`; el listado no lo declara).
   *
   * Duplica el par plano `pedido`/`pedido_folio` que ya viaja en el
   * encabezado, y es a propósito: el backend lo agrupa así (helper compartido
   * `armar_pedido_vinculado`) para poder añadirle claves —cliente, fecha— sin
   * inventar campos planos nuevos. Se prefiere este objeto para NAVEGAR al
   * pedido, porque su presencia es la única señal de que el pedido madre
   * existe; el par plano se queda para rotular.
   *
   * `null` cuando la orden no tiene pedido. `folio` nunca es `null` aunque
   * `Pedido.folio` sí lo sea: el helper cae al PK en string. Trae el `cliente`
   * del pedido (EC-880).
   */
  pedido_vinculado: PedidoVinculado | null;
  /**
   * `true` cuando el pedido tiene piezas programadas SIN talla identificable
   * (renglones con `talla` nula que genera el pipeline de picking). El total
   * por `pedido_detalle` sigue siendo exacto; lo que no puede afirmarse es a
   * qué talla concreta corresponde cada pieza. Hoy es `false` en toda la base.
   */
  reparto_por_talla_aproximado: boolean;
}

// ─── Onboarding / alta ───────────────────────────────────────────────────────

/**
 * Ubicación del bordado dentro de la prenda, tal cual viene en
 * `bordado_config.ubicaciones` de la talla.
 *
 * Sigue siendo JSON LIBRE del pedido —el backend lo reenvía sin normalizar y
 * solo mira `codigo`/`nombre` para derivar `posicion_sugerida`—, pero el shape
 * está confirmado contra datos reales: 42 de 43 tallas con `lleva_bordado` traen
 * exactamente estas 12 claves, y ninguna trae más de una ubicación. De ahí que
 * se cierre el tipo (sin índice abierto) y que TODO campo quede opcional o
 * nullable: es la captura de una cotización, no un contrato del serializer, así
 * que cualquier clave puede faltar o llegar vacía y quien la pinte debe
 * comprobarla antes.
 *
 * `nombre` NO aparece en ningún registro real; se conserva porque el backend lo
 * lee como respaldo de `codigo` al calcular `posicion_sugerida`.
 */
export interface EmbroideryOnboardingUbicacion {
  codigo?: string | null;
  nombre?: string | null;
  descripcion_posicion?: string | null;
  /**
   * URL absoluta al servidor de archivos (`NEXT_PUBLIC_NGROK_BASE_URL`).
   * Es la ÚNICA imagen real del bordado: `EmbroideryOnboardingDetalle.foto`
   * llega `null` en el 100% de los registros porque el extractor del backend la
   * busca en la raíz del config, donde no está.
   */
  imagen?: string | null;
  ancho_cm?: number | null;
  alto_cm?: number | null;
  color_hilo?: string | null;
  pantones?: string | null;
  // Técnicas aplicadas. Se capturan como banderas independientes: una ubicación
  // puede combinar varias, y en los datos actuales todas llegan en `false`.
  dtf?: boolean;
  sublimado?: boolean;
  serigrafia?: boolean;
  revelado?: boolean;
  nuevo_ponchado?: boolean;
}

/**
 * Foto del bordado. El backend busca la primera clave no vacía entre
 * `foto`/`imagen`/`imagen_url`/`foto_url` de `bordado_config` y, si el valor
 * es un string, lo envuelve como `{ url }`; si ya era un objeto, lo reenvía
 * tal cual. De ahí que `url` sea opcional y el índice quede abierto.
 */
export interface EmbroideryOnboardingFoto {
  url?: string;
  [key: string]: unknown;
}

/**
 * Renglón POR TALLA del pedido candidato — el "estado de la verdad" de lo que
 * aún se puede programar a bordado.
 *
 * `cantidad_asignada` es lo ya programado por las OBs activas del pedido y
 * `cantidad_pendiente = cantidad_pedido - cantidad_asignada` (acotado a 0). El
 * backend devuelve TODAS las líneas elegibles del pedido, incluidas las que ya
 * no tienen pendiente (`cantidad_pendiente === 0`), para que la UI pueda
 * mostrarlas agotadas en vez de ocultarlas — mismo criterio que
 * `PickingOnboardingTalla`.
 *
 * Las tres cantidades son NÚMEROS en el JSON (`float`), no el string decimal
 * habitual de inventario: `PedidoDetalleTalla.cantidad` es un
 * `PositiveIntegerField` y las prendas se bordan enteras.
 *
 * `color_id`/`color_nombre` cuelgan del `PedidoDetalle` (no de la talla) y son
 * nullable, igual que `posicion_sugerida`, `foto` y `notas`, que salen de
 * `bordado_config` y pueden no estar capturados. `ubicaciones` siempre es un
 * arreglo, posiblemente vacío.
 */
export interface EmbroideryOnboardingDetalle {
  /** Id de `PedidoDetalleTalla` — el que viaja en `detalles_override`. */
  pedido_detalle_talla_id: number;
  pedido_detalle_id: number;
  /**
   * `null` en una línea de MUESTRA (`PedidoDetalle.producto` es nullable). El
   * backend solo la ofrece con SKU (`sku_muestra`) y el POST la acepta (EC-964).
   * Este onboarding no manda `producto_nombre_externo`: la identifica su `sku`.
   */
  producto_id: number | null;
  producto_nombre: string | null;
  talla_id: number | null;
  talla_nombre: string | null;
  color_id: number | null;
  color_nombre: string | null;
  cantidad_pedido: number;
  cantidad_asignada: number;
  cantidad_pendiente: number;
  posicion_sugerida: string | null;
  ubicaciones: EmbroideryOnboardingUbicacion[];
  foto: EmbroideryOnboardingFoto | null;
  notas: string | null;
  /**
   * Técnicas capturadas en la cotización para esta línea, en claves del enum.
   * Mismo campo que publica el detalle de la orden (ver
   * `EmbroideryOrderDetailLine.tipos_servicio`), aquí como ANTICIPO: se ve al
   * decidir cantidades, antes de que la orden exista.
   *
   * Solo el onboarding de BORDADO los puebla. El de reflejante y el de
   * corte-manga comparten la vista del backend y devuelven las mismas dos
   * claves siempre vacías, así que sus tipos no las declaran a propósito.
   */
  tipos_servicio: string[];
  /** Las mismas técnicas ya rotuladas por el backend. Nunca ausente; `[]` normal. */
  tipos_servicio_display: TipoServicioDisplay[];
  // ── SKU y existencias (solo bordado) ─────────────────────────────────────
  // OPCIONALES: un backend anterior a nucleo-erp#484 no manda las claves.
  // Ese mismo cambio oculta del onboarding las tallas sin variante ni
  // `sku_muestra`, así que la UI no filtra nada por SKU por su cuenta.
  /** `variante.sku`, o `sku_muestra` en una muestra sin variante. */
  sku?: string | null;
  /**
   * `cod_proscai` del PRODUCTO (el back usa el de la variante solo si el del
   * producto está vacío); `null` si ambos están vacíos o no hay variante. En el
   * catálogo oficial el SKU empieza con él (`B00066` → `B00066ARE2XC`).
   */
  sku_proscai?: string | null;
  /**
   * Suma de `Existencia.cantidad` de la variante en TODOS los almacenes de la
   * empresa del pedido (sin acotar por sucursal ni tipo de almacén). `0` sin
   * filas; `null` cuando la talla no tiene variante (solo `sku_muestra`).
   */
  existencias?: number | null;
}

/**
 * Pedido candidato del catálogo (`GET /produccion/orden-bordado/onboarding/`).
 *
 * El backend arma este objeto a mano en la vista (no vía serializer): son
 * pedidos activos, de la empresa del usuario y de sus `sucursales_permitidas`,
 * con AL MENOS una talla marcada `lleva_bordado=True` y `cantidad > 0`,
 * ordenados `-created_at, -id`.
 *
 * El catálogo se acota por SALDO, no por existencia de OB: un pedido que ya
 * tiene órdenes de bordado sigue apareciendo mientras alguna de sus líneas
 * conserve `cantidad_pendiente > 0`, y desaparece por completo cuando todas
 * quedan en 0. (Antes no se excluía nada; ahora sí — un pedido cubierto al
 * 100% ya no es candidato.)
 *
 * `folio`, `cliente_nombre` y `sucursal_nombre` pueden ser `null`
 * (`Pedido.folio` es nullable y los nombres se leen con `getattr(..., None)`).
 */
export interface EmbroideryOnboardingPedido {
  id: number;
  folio: string | null;
  cliente: number | null;
  cliente_nombre: string | null;
  sucursal: number | null;
  sucursal_nombre: string | null;
  detalles: EmbroideryOnboardingDetalle[];
  /** Lo que Mesa de Control programó a bordado; solo informativo. */
  // Opcional: un backend sin a3f232f no manda la clave y el indicador se oculta.
  programado?: WorkOrderProgramado;
  /** nucleo-erp#1274: lo programado a este destino menos lo que ya está en órdenes activas. */
  disponible_programado?: number | null;
}

/**
 * Operador del catálogo: usuarios activos de la empresa. `nombre` ya viene
 * resuelto por el backend (`get_full_name()` y, si queda vacío, el email).
 *
 * Es DECORATIVO: `usuario_asignado` es `read_only` en el serializer y el
 * service lo fija al usuario autenticado (`usuario_asignado=user`) sin mirar
 * el body. Por eso el formulario lo muestra en solo lectura y NO lo envía.
 */
export interface EmbroideryOnboardingOperador {
  id: number;
  nombre: string;
}

/**
 * Respuesta del onboarding.
 *
 * `preview.folio_ob_sugerido` NO se muestra en el formulario a propósito: se
 * calcula con la sucursal POR DEFECTO del usuario, mientras que el folio real
 * se consume con la sucursal DEL PEDIDO (`generate_ob_folio(pedido.empresa_id,
 * pedido.sucursal_id)`), así que puede no coincidir. El folio que se le enseña
 * al usuario es siempre el `folio_bordado` de la respuesta del POST.
 */
export interface EmbroideryOnboardingData {
  pedidos: EmbroideryOnboardingPedido[];
  operadores: EmbroideryOnboardingOperador[];
  preview: { folio_ob_sugerido: string | null };
}

/**
 * Renglón de `detalles_override` — la línea del pedido que SÍ entra en esta
 * orden, y con cuántas piezas.
 *
 * `pedido_detalle_talla_id` es el `pedido_detalle_talla_id` de
 * `EmbroideryOnboardingDetalle` (o sea, `PedidoDetalleTalla.id`), NO el
 * `pedido_detalle_id`.
 *
 * `cantidad` es un ENTERO de piezas: el serializer rechaza con `400` cualquier
 * fraccionario (`` `cantidad` debe ser un número entero de piezas ``) porque
 * `PedidoDetalleTalla.cantidad` es un `PositiveIntegerField` y los residuos de
 * coma flotante dejaban pendientes de 1e-15 que ninguna OB podía consumir.
 * Viaja como número, no como string decimal.
 *
 * El backend rechaza además: ids repetidos, ids ajenos al `pedido` del body,
 * ids sin `lleva_bordado`, `cantidad <= 0` y `cantidad` mayor a la contratada
 * en el pedido — todos como `400` bajo la clave `detalles_override`.
 */
export interface EmbroideryOrderDetalleOverride {
  pedido_detalle_talla_id: number;
  cantidad: number;
}

/**
 * Cuerpo de `POST /produccion/orden-bordado/onboarding/`.
 *
 * El backend deriva `empresa`/`sucursal` del pedido, `usuario_asignado` del
 * usuario autenticado y `folio_bordado` de la serie de folios;
 * `estatus_bordado`/`activo`/`fecha_inicio` toman su default. Todos ésos son
 * `read_only` (o `auto_now_add`) y se ignoran en silencio si se envían — por
 * eso NO forman parte de este tipo, mismo criterio que `CreatePackingPayload`.
 *
 * `detalles_override` es OPCIONAL y estrictamente aditivo:
 *  - AUSENTE (o vacío) → comportamiento histórico: el service deriva los
 *    renglones solo, uno por cada `PedidoDetalleTalla` con `lleva_bordado=True`
 *    del pedido, al 100% de su cantidad. Es la ruta del alta de un solo paso
 *    que existe hoy. Sobre un pedido ya cubierto al 100% responde `409`.
 *  - PRESENTE → la orden incluye SOLO esas líneas, con esas cantidades. Un
 *    mismo pedido puede acumular varias OB parciales hasta cubrirse (ya no
 *    existe la constraint `uq_orden_bordado_activa_por_pedido`), y por eso
 *    esta ruta NO emite el `409` de duplicado: si algo excede el saldo,
 *    responde `400` con `detalles_exceso`.
 *
 * `detalles` (los renglones ya creados) sigue sin enviarse nunca: es la
 * respuesta, no el cuerpo.
 */
export interface CreateEmbroideryOrderPayload {
  pedido: number;
  observaciones?: string;
  detalles_override?: EmbroideryOrderDetalleOverride[];
}

// ─── Edición / avances ───────────────────────────────────────────────────────

/**
 * Cuerpo de `PATCH /produccion/orden-bordado/{id}/` — actualización parcial de
 * una orden de bordado. Todos los campos son opcionales: se envía solo lo que
 * cambia.
 */
export interface UpdateEmbroideryOrderPayload {
  estatus_bordado?: EmbroideryOrderStatus;
  maquina_asignada?: string | null;
  observaciones?: string | null;
  usuario_asignado?: number | null;
  /**
   * Proveedor externo, o `null` para devolver la orden a bordado interno. El
   * backend valida que pertenezca a la empresa de la orden y responde `400`
   * bajo la clave `proveedor` si no (ver `parseEmbroideryUpdateError`).
   */
  proveedor?: number | null;
}

/**
 * Cuerpo de `POST /produccion/bordado-avances/` — registra un avance contra la
 * orden `ob` completa (captura por OB, EC-491).
 *
 * Solo viaja lo que el backend persiste. `orden_bordado_detalle`,
 * `pedido_detalle_talla`, `usuario` y `puntadas_total` son de solo lectura y se
 * ignorarían en silencio: el backend inyecta el usuario autenticado y calcula
 * `puntadas_total = round(puntadas_por_pieza × cantidad_bordada)`.
 * `puntadas_realizadas` —el contador manual heredado— sigue siendo escribible,
 * pero dejó de capturarse y no se envía.
 */
export interface CreateAvancePayload {
  ob: number;
  cantidad_bordada: number;
  puntadas_por_pieza: number;
  comentario?: string;
}
