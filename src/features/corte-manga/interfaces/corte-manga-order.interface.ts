import type { DocumentCancellationFields } from "@/src/features/document-cancellation/interfaces/document-cancellation.interface";
import type { WorkOrderAvanceFields } from "@/src/features/work-order-avances/interfaces/work-order-avance.interface";
import type { WorkOrderProgramado } from "@/src/interfaces/work-order-programado.interface";
import type { PedidoVinculado } from "@/src/features/orders/interfaces/pedido-vinculado.interface";

/**
 * Contratos del endpoint de órdenes de corte de manga
 * (`/produccion/orden-corte-manga/`).
 *
 * Verificados contra el esquema OpenAPI DESPLEGADO (`/api/schema/`, componentes
 * `OrdenesCorteManga` / `OrdenCorteMangaDetalle` / `EstatusCorteEnum`) y contra
 * el checkout de `nucleo-erp` (`produccion/models.py`,
 * `produccion/api/serializers.py`, `produccion/api/views.py`,
 * `produccion/services/orden_corte_manga_service.py`) — ambos coinciden.
 *
 * Los nombres de campo se conservan en español, tal cual el contrato del API.
 *
 * OJO — no confundir con `features/quotes/**`, donde "corte de manga" es un
 * ADDON de una partida de cotización (`lleva_corte_manga` /
 * `corte_manga_config`). Aquí es la ORDEN DE TRABAJO que se emite a producción
 * a partir de esas partidas: modelos, endpoints y ciclos de vida distintos.
 */

/**
 * Estatus de una orden de corte de manga (`OrdenesCorteManga.EstatusCorte`,
 * enteros 1-7).
 *
 * Toda orden NACE en `1` (Pendiente): `estatus_corte` está en los
 * `read_only_fields` del serializer del ALTA, así que ninguna ruta de alta
 * puede escribir otro valor. Desde nucleo-erp #755 se avanza con
 * `PATCH /produccion/orden-corte-manga/{id}/` (ver
 * `UpdateCorteMangaOrderPayload`): sin reglas de transición, y `7` (Cancelado)
 * es terminal — una orden cancelada responde `400` a cualquier `PATCH`.
 *
 * DIFERENCIA con reflejante y bordado: el `3` aquí es `Cortando` (reflejante:
 * `Aplicando`; bordado: `Bordando`). Los tres enums son gemelos en forma pero
 * NO en etiquetas; no se comparten configs.
 */
export type CorteMangaOrderStatus = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/**
 * Renglón de `detalles`, embebido en cada orden del listado Y del detalle.
 *
 * Son DOS serializers distintos, pero este tipo describe la INTERSECCIÓN, que
 * es lo único que el frontend consume: el del listado
 * (`OrdenCorteMangaDetalleListSerializer`) trae exactamente estas claves, y el
 * del detalle (`OrdenCorteMangaDetalleSerializer`) añade
 * `corte_manga_config`/`ubicaciones`/`foto`/`notas`, que NO se declaran aquí
 * porque hoy nada las pinta (ver `configuracion` más abajo). Tipar los cuatro
 * invitaría a construir UI para un contenido que todavía no se ha verificado
 * contra datos reales — mismo criterio que en OB/OR.
 *
 * ESTADO REAL DE `color` Y `configuracion`: desde el commit `1884b69`
 * (2026-08-05), la ÚNICA ruta de alta viva —`OrdenCorteMangaService.save`,
 * la que atienden `POST /produccion/orden-corte-manga/` y `.../onboarding/`—
 * copia ambos campos de `pedido_detalle`/`talla` al construir cada detalle
 * (`color=getattr(dt.pedido_detalle, "color", None)`,
 * `configuracion=dt.corte_manga_config` si es un dict no vacío). O sea: en
 * filas creadas HOY, `null` en `color` refleja que el `pedido_detalle` de
 * origen no tenía color asignado, no un hueco del backend.
 *
 * Antes de ese commit, `save` dejaba ambos en su default `null` sin copiarlos
 * — de ahí que existan filas históricas (anteriores al 2026-08-05) con
 * `color`/`configuracion` en `null` pese a que su `pedido_detalle` sí tenía
 * el dato: eso SÍ es un hueco de datos heredado, no el comportamiento actual.
 *
 * La generación automática al autorizar una cotización
 * (`ventas/api/views.py::_generar_ordenes_corte_manga`) también poblaba ambos,
 * pero su llamada está COMENTADA desde una decisión de negocio del
 * 2026-07-31: las órdenes de trabajo se generan solo manualmente desde sus
 * módulos. La generación desde picking
 * (`wms/services/picking_pipeline/work_orders.py::generar_ordenes`) puebla
 * `configuracion`, pero NADIE la invoca: `PickingService` descarta los flags
 * `generar_orden_*` y devuelve `ordenes_trabajo_generadas = []`.
 *
 * `cantidad` es un `FloatField`, o sea un NÚMERO en el JSON (no el string
 * decimal habitual de los campos de inventario).
 *
 * Los `*_nombre` se declaran nullable porque el backend los resuelve con un
 * `source` con punto (`talla.nombre`) sobre FKs que SÍ admiten nulo
 * (`talla`/`color` son `SET_NULL`): DRF devuelve `null` cuando el eslabón
 * intermedio no existe. El esquema OpenAPI los marca `string` requerido
 * —drf-spectacular no modela ese caso—, no porque nunca sean nulos.
 */
export interface CorteMangaOrderLine {
  id: number;
  /** SKU de la variante. Opcional: pedido al backend. */
  sku?: string | null;
  /** Parcialidad por línea, como bordado y reflejante. Opcionales: pedidos al backend. */
  cantidad_pedido?: number | null;
  cantidad_asignada?: number | null;
  cantidad_pendiente?: number | null;
  /** FK a la orden de corte de manga contenedora (`OrdenesCorteManga.id`). */
  ocm: number;
  pedido_detalle: number;
  /** `null` en un renglón de MUESTRA con SKU, sin producto de catálogo (EC-964). */
  producto: number | null;
  /**
   * Se OMITE (no llega en `null`) en un renglón sin producto: es
   * `CharField(source='producto.nombre')`, mismo caso que `color_nombre`. Rotular
   * con `workOrderProductLabel`.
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
  /**
   * `JSONField(null=True)` de forma LIBRE — el esquema OpenAPI lo declara sin
   * `type`, solo `nullable: true`. Se tipa `unknown` y no con una forma
   * inventada: hoy llega `null` siempre (ver la nota del bloque) y la única
   * forma conocida que ALGUNA VEZ se escribió aquí es la
   * `corte_manga_config` de ventas (`{ tipo: string } | null`, ver
   * `features/quotes`), que ninguna ruta viva copia. `unknown` obliga a
   * estrechar en el punto de uso el día que se renderice, en vez de confiar en
   * una forma que nadie garantiza.
   */
  configuracion: unknown;
}

/**
 * Renglón de `GET /produccion/orden-corte-manga/` (listado).
 *
 * `empresa` y `sucursal` viajan como ids CRUDOS, pero —a diferencia de lo que
 * podía hacer reflejante cuando se construyó su listado— sus nombres resueltos
 * (`empresa_nombre`/`sucursal_nombre`) YA están DESPLEGADOS: el esquema OpenAPI
 * en producción los declara `string` requerido, y el serializer los produce con
 * `source='empresa.razon_social'` / `source='sucursal.nombre'` sobre FKs no
 * nulables (`CASCADE`, sin `null=True`) hacia campos tampoco nulables. Por eso
 * se tipan `string` a secas, sin el `| undefined` defensivo de
 * `ReflectiveOrder`, y por eso este listado sí puede tener columna de sucursal.
 *
 * `usuario_asignado` también trae su nombre resuelto (`usuario_nombre`): un
 * `SerializerMethodField` que devuelve `get_full_name()` y, si queda vacío, el
 * email.
 *
 * `activo` siempre llega `true` (el queryset filtra `activo=True`; el `DELETE`
 * es un soft delete que saca la fila del listado).
 *
 * RUTA DE ALTA: hoy solo una, `OrdenCorteMangaService.save`, que fija
 * `usuario_asignado` = usuario autenticado y consume el folio de la serie
 * `ORDEN_CORTE_MANGA` (`generate_ocm_folio`). La generación automática desde
 * ventas —que NO asignaba usuario y caía al literal `OCM-<folio del pedido>` si
 * no había serie configurada— está deshabilitada desde el 2026-07-31 (ver
 * `CorteMangaOrderLine`). De ahí que `usuario_nombre` se tipe nullable pese a
 * que las altas NUEVAS siempre lo traigan: las filas históricas de esa ruta sí
 * pueden tenerlo en `null`, y por eso mismo pueden convivir dos formatos de
 * `folio_ocm` en la misma tabla. El folio se muestra tal cual llega, sin
 * normalizar ni validar.
 */
/** Otra OCM activa del mismo pedido. */
export interface CorteMangaOrderSibling {
  id: number;
  folio_ocm?: string | null;
  fecha_inicio: string;
}

export interface CorteMangaOrder extends WorkOrderAvanceFields, DocumentCancellationFields {
  /** Fecha de alta del pedido ligado (`YYYY-MM-DD`). En el listado y, desde EC-880, en el detalle. */
  fecha_pedido?: string | null;
  /**
   * `fecha_compromiso` del pedido (`YYYY-MM-DD`); `null` si el pedido no tiene
   * clasificación. En el listado y, desde EC-880, en el detalle.
   */
  fecha_vence?: string | null;
  /**
   * Cobertura del pedido, como bordado y reflejante. Solo en el retrieve;
   * opcionales porque el listado no las trae.
   */
  cantidad_cubierta?: number;
  cantidad_contratada?: number;
  cobertura_completa?: boolean;
  otras_ordenes_del_pedido?: CorteMangaOrderSibling[];
  id: number;
  folio_ocm: string;
  estatus_corte: CorteMangaOrderStatus;
  /**
   * Etiqueta ya resuelta de `estatus_corte`, que el backend devuelve en el
   * listado y en el detalle. Se usa solo como RESPALDO de la etiqueta local
   * (ver `corteMangaStatusEntry`): el enum de Python omite acentos, así que la
   * de este frontend gana para los códigos conocidos.
   */
  estatus_corte_display: string;
  /** `auto_now_add`: es la fecha de ALTA, nunca nula. */
  fecha_inicio: string;
  /**
   * La sella el backend al pasar a `5` (Completado) si no tenía una, y la
   * limpia al reabrir la orden (nucleo-erp #786); la UI no la captura.
   */
  fecha_fin: string | null;
  observaciones: string | null;
  activo: boolean;
  empresa: number;
  /** Nombre legible de la empresa (`source='empresa.razon_social'`, `Empresa`
   *  no tiene campo `nombre`). Ver la nota del bloque: desplegado y no nulable. */
  empresa_nombre: string;
  sucursal: number;
  /** Nombre legible de la sucursal (`source='sucursal.nombre'`). Misma garantía
   *  que `empresa_nombre`. */
  sucursal_nombre: string;
  pedido: number;
  /** `Pedido.folio` es nullable: puede llegar `null`. */
  pedido_folio: string | null;
  usuario_asignado: number | null;
  /**
   * Nombre ya resuelto del operador (`get_full_name()` o, en su defecto, el
   * email). `null` cuando `usuario_asignado` lo es — el `SerializerMethodField`
   * corta con `return None`, aunque el esquema OpenAPI lo marque `string`
   * requerido (drf-spectacular no infiere el tipo de retorno de un
   * `SerializerMethodField`).
   */
  usuario_nombre: string | null;
  detalles: CorteMangaOrderLine[];
  /**
   * `{id, folio}` del pedido madre, armado por el MISMO helper compartido que
   * ya usan bordado y reflejante (`armar_pedido_vinculado`), así que la forma es
   * idéntica en los tres módulos. Trae el `cliente` del pedido (EC-880).
   *
   * OPCIONAL —y es la única forma correcta de tiparlo— porque su presencia
   * depende de la ACCIÓN, y este mismo tipo describe las dos: solo
   * `OrdenesCorteMangaRetrieveSerializer` lo declara, así que llega en
   * `GET /{id}/` y NO en el listado ni en la respuesta del alta (verificado en
   * el esquema desplegado: está en `OrdenesCorteMangaRetrieve` y no en
   * `OrdenesCorteMangaList`/`OrdenesCorteManga`). Quien lo consuma debe
   * comprobarlo antes de usarlo, no asumirlo presente.
   *
   * Se prefiere este objeto para NAVEGAR al pedido —su presencia es la única
   * señal de que el pedido madre existe—; el par plano `pedido`/`pedido_folio`
   * se queda para rotular. `null` cuando la orden no tiene pedido; `folio` nunca
   * es `null` aunque `Pedido.folio` sí lo sea, porque el helper cae al PK en
   * string.
   *
   * El esquema OpenAPI lo declara `string` porque drf-spectacular no infiere el
   * tipo de retorno de un `SerializerMethodField` — mismo caso ya documentado en
   * `usuario_nombre`.
   */
  pedido_vinculado?: PedidoVinculado | null;
}

/**
 * Fila del listado en MODO SERVIDOR con `ligero=true` (EC-1046/EC-1047): la
 * misma fila sin `detalles`, con `num_partidas` (renglones) en su lugar. El
 * avance (`resumen_avance`) llega ya calculado.
 */
export type CorteMangaOrderListRow = Omit<CorteMangaOrder, "detalles"> & { num_partidas: number };

// ─── Onboarding / alta ───────────────────────────────────────────────────────

/**
 * Pedido candidato del catálogo
 * (`GET /produccion/orden-corte-manga/onboarding/`).
 *
 * El backend arma este objeto a mano en la vista (no vía serializer): son
 * pedidos activos, de la empresa del usuario y de sus `sucursales_permitidas`,
 * con AL MENOS una talla marcada `lleva_corte_manga=True`, ordenados
 * `-created_at, -id`.
 *
 * OJO: comportamiento OBSERVADO en vivo, no confirmado en el código del
 * backend: un pedido cubierto al 100% por OCM existentes deja de aparecer en el
 * catálogo (al crear la OCM que lo cubría, desapareció de la respuesta
 * inmediatamente). Aun así el 409 de duplicado sigue siendo posible —p. ej.
 * otro usuario crea la orden entre la carga del catálogo y el envío—, y es el
 * caso que atiende el bloque ámbar de `CorteMangaOrderStep2`.
 *
 * `folio`, `cliente_nombre` y `sucursal_nombre` pueden ser `null`
 * (`Pedido.folio` es nullable y los nombres se leen con `getattr(..., None)`).
 */
/**
 * Renglón de `CorteMangaOnboardingPedido.detalles`: una talla del pedido marcada
 * `lleva_corte_manga`. Solo se tipan los campos vistos en una respuesta real, con
 * la nulabilidad observada:
 *  - `producto_id`/`producto_nombre` llegan `null` en las tallas de MUESTRA
 *    (su nombre viaja en `producto_nombre_externo` desde EC-964);
 *    `color_id`/`color_nombre` también se vieron `null` en esas líneas.
 *
 * La respuesta trae además `posicion_sugerida`, `ubicaciones`, `foto`, `notas`,
 * `tipos_servicio` y `tipos_servicio_display`, que no se tipan: solo se han visto
 * `null` o vacíos, así que su forma real no está confirmada.
 */
export interface CorteMangaOnboardingDetalle {
  pedido_detalle_talla_id: number;
  pedido_detalle_id: number;
  producto_id: number | null;
  producto_nombre: string | null;
  talla_id: number;
  talla_nombre: string;
  color_id: number | null;
  color_nombre: string | null;
  cantidad_pedido: number;
  cantidad_asignada: number;
  cantidad_pendiente: number;
  // ── Muestras con SKU (EC-964) ────────────────────────────────────────────
  // OPCIONALES: un backend anterior a EC-964 no manda las claves. El backend ya
  // oculta las muestras SIN SKU (del GET y del POST). A diferencia de bordado,
  // este onboarding NO manda `existencias`. El Paso 2 del alta rotula la muestra
  // con `workOrderProductLabel` y pinta su SKU (`workOrderLineSampleSku`).
  /** `variante.sku`, o `sku_muestra` de la talla en una muestra. */
  sku?: string | null;
  /** `cod_proscai` del producto; `null` en una muestra. */
  sku_proscai?: string | null;
  /** Nombre de la MUESTRA; `null` en una línea de catálogo. */
  producto_nombre_externo?: string | null;
}

export interface CorteMangaOnboardingPedido {
  id: number;
  folio: string | null;
  cliente: number | null;
  cliente_nombre: string | null;
  sucursal: number | null;
  sucursal_nombre: string | null;
  /**
   * Detalle POR TALLA con corte de manga y su saldo: las líneas del Paso 2 del
   * alta (EC-967). Es la razón de la ventana de 5 s de
   * `useCorteMangaOnboarding`: `cantidad_asignada`/`cantidad_pendiente` cambian
   * cuando otra OCM cubre el pedido. Incluye líneas con `cantidad_pendiente = 0`.
   */
  detalles: CorteMangaOnboardingDetalle[];
  /**
   * Lo que Mesa de Control programó a corte de manga: UN total por pedido, sin
   * desglose por línea. Con `asignado`/`disponible` topa el Paso 2
   * (`getWorkOrderSaldo`).
   */
  // Opcional: un backend sin a3f232f no manda la clave y el indicador se oculta.
  programado?: WorkOrderProgramado;
  /** nucleo-erp#1274: lo programado a este destino menos lo que ya está en órdenes activas. */
  disponible_programado?: number | null;
}

/**
 * Operador del catálogo: usuarios activos de la empresa
 * (`Usuario.objects.filter(empresa=empresa, is_active=True)`). `nombre` ya
 * viene resuelto por el backend (`get_full_name().strip()` y, si queda vacío,
 * el email).
 *
 * NO ES UN SELECTOR DE ASIGNACIÓN, y conviene ser explícito porque el nombre
 * del catálogo lo sugiere: `usuario_asignado` está en los `read_only_fields`
 * del serializer y `OrdenCorteMangaService.save` lo fija al usuario autenticado
 * (`usuario_asignado=user`) sin mirar el body. Su ÚNICO uso en el frontend es
 * resolver cómo NOMBRAR a ese usuario en la UI: se busca el id de la sesión
 * dentro de este arreglo para reutilizar el nombre que el backend ya resolvió,
 * en vez de recomponerlo en el cliente (ver `resolveAssignedOperator`). Por eso
 * el formulario lo muestra en SOLO LECTURA y no lo envía — igual que reflejante
 * y bordado.
 */
export interface CorteMangaOnboardingOperador {
  id: number;
  nombre: string;
}

/**
 * Respuesta del onboarding.
 *
 * `preview.folio_ocm_sugerido` es APROXIMADO y así se rotula en la UI: el
 * backend lo calcula con la sucursal POR DEFECTO del usuario
 * (`preview_ocm_folio(empresa.pk, sucursal_default.pk)`), mientras que el folio
 * REAL se consume con la sucursal DEL PEDIDO
 * (`generate_ocm_folio(pedido.empresa_id, pedido.sucursal_id)`) — y
 * `SerieFolio` está acotada por sucursal, así que ambos difieren en cuanto el
 * pedido elegido no sea de la sucursal por defecto de quien captura. Llega
 * `null` cuando el usuario no tiene `sucursal_default` o el cálculo falla.
 *
 * El folio DEFINITIVO es siempre el `folio_ocm` de la respuesta del POST; es el
 * único que se afirma sin reservas (ver `useCreateCorteMangaOrder`).
 */
export interface CorteMangaOnboardingData {
  pedidos: CorteMangaOnboardingPedido[];
  operadores: CorteMangaOnboardingOperador[];
  preview: { folio_ocm_sugerido: string | null };
}

/**
 * Cuerpo de `POST /produccion/orden-corte-manga/onboarding/`.
 *
 * SOLO estos tres campos. El backend deriva `empresa`/`sucursal` del pedido,
 * `usuario_asignado` del usuario autenticado y `folio_ocm` de la serie de
 * folios; `estatus_corte`/`activo`/`fecha_inicio` toman su default.
 *
 * El esquema OpenAPI desplegado (`OrdenesCorteMangaRequest`) declara exactamente
 * cuatro campos escribibles —`pedido` (requerido), `prioridad`, `observaciones`
 * y `fecha_fin`— y `pedido` es el único obligatorio. `fecha_fin` queda FUERA de
 * este tipo: el serializer lo acepta, pero `OrdenCorteMangaService.save`
 * construye la orden campo por campo y nunca lo lee, así que se aceptaría y se
 * descartaría en silencio; un campo de formulario para él prometería una
 * decisión que el backend ignora.
 *
 * DIFERENCIA con reflejante: allá `estatus_reflejante` TAMBIÉN es escribible (y
 * también se descarta). Aquí `estatus_corte` es `read_only` en el serializer, de
 * modo que el backend ni siquiera lo admite — una razón menos para que este tipo
 * lo incluya.
 *
 * `detalles_override` es OPCIONAL en el backend y el asistente lo manda SIEMPRE
 * (EC-967), igual que reflejante:
 *  - AUSENTE (o vacío) → el service deriva un renglón por cada
 *    `PedidoDetalleTalla` elegible, al 100% de su cantidad. Sobre un pedido
 *    programado a corte de manga solo en parte responde 400 por exceder lo
 *    programado, y sobre uno ya cubierto, 409.
 *  - PRESENTE → la orden incluye SOLO esas líneas, con esas cantidades; un
 *    pedido puede acumular varias OCM parciales. Si algo excede, 400 con
 *    `detalles_exceso` o con el mensaje del tope programado.
 *
 * `detalles` (los renglones ya creados) no se envía nunca: es la respuesta.
 */
export interface CreateCorteMangaOrderPayload {
  pedido: number;
  observaciones?: string;
  detalles_override?: CorteMangaOrderDetalleOverride[];
}

/**
 * Renglón de `detalles_override`: la línea del pedido que entra en esta orden y
 * con cuántas piezas. `pedido_detalle_talla_id` es el de
 * `CorteMangaOnboardingDetalle` (`PedidoDetalleTalla.id`), NO el
 * `pedido_detalle_id`; `cantidad` es un ENTERO > 0 que viaja como número.
 *
 * El serializer rechaza con 400 bajo `detalles_override`: renglón que no es
 * objeto, id faltante o repetido, id ajeno al pedido, línea sin
 * `lleva_corte_manga`, cantidad no numérica, <= 0, fraccionaria o mayor a la de
 * la línea. OJO: compara el id CRUDO, así que `5` y `"5"` no cuentan como
 * repetidos y el service los fusiona en silencio; el front manda siempre ids
 * numéricos y sin repetir (`WorkOrderLineOverridesSchema`).
 */
export interface CorteMangaOrderDetalleOverride {
  pedido_detalle_talla_id: number;
  cantidad: number;
}

/**
 * Cuerpo de `PATCH /produccion/orden-corte-manga/{id}/` (nucleo-erp #755,
 * `OrdenesCorteMangaEditarSerializer`). Edición PARCIAL: solo viaja lo que
 * cambia.
 *
 * A diferencia del alta (donde `estatus_corte` es `read_only`), este serializer
 * SÍ lo persiste. Solo lleva los campos que edita la UI; uno que el serializer
 * no persiste se descarta en silencio con `200`. `fecha_fin` no está en este
 * tipo: la UI no la captura y el backend la sella al entrar a `5` (Completado)
 * y la limpia al reabrir, solo si la clave falta del cuerpo (nucleo-erp #786).
 */
export interface UpdateCorteMangaOrderPayload {
  estatus_corte?: CorteMangaOrderStatus;
  observaciones?: string | null;
}
