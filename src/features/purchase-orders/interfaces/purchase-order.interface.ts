import type { PurchaseOrderDetalleItem } from "./purchase-order-onboarding.interface";
import type { ReceiptDetail } from "@/src/features/receipts/interfaces/receipt.interface";
import type { TipoCompra } from "../constants/purchaseOrderTipoCompra";

//
// ─── Relaciones resueltas por el backend ────────────────────────────────────
//

/**
 * Pedido de venta ligado a la orden de compra, ya resuelto por el backend
 * (`{ id, folio }`). Es la forma de cada elemento de `pedidos_vinculados` y
 * también la de `pedido_vinculado` del detalle (mismo helper
 * `armar_pedido_vinculado` que alimenta bordado, reflejante, corte de manga y
 * producción).
 *
 * `folio` puede ser `null`: `Pedido.folio` es nullable.
 */
export interface PedidoVinculado {
  id: number;
  folio: string | null;
}

/**
 * Elemento de `pedidos_vinculados` de una orden de compra: además de
 * `{ id, folio }`, el estado del pedido y su cliente (nucleo-erp #969, EC-782),
 * de la misma fila que ya trae el prefetch. Incluye los pedidos CANCELADOS o
 * dados de baja (`activo: false`): así la OC avisa de un ligado que ya no está
 * disponible sin consultar cada pedido aparte.
 */
export interface PedidoVinculadoOC extends PedidoVinculado {
  /** `Pedido.estatus` (`PEDIDO_ESTATUS`, 5 = cancelado). */
  estatus: number;
  /** `false` = dado de baja (cancelar un pedido también lo deja inactivo). */
  activo: boolean;
  cliente_nombre: string | null;
}

/**
 * Tipo de compra de la orden. Decide la serie del folio al confirmarla
 * (`aceptar`): `MP` (materia prima, el default del backend) o `PT` (producto
 * terminado). Se deriva del mapa de etiquetas de
 * `constants/purchaseOrderTipoCompra.ts`, su fuente única.
 */
export type { TipoCompra };

/**
 * Tipos de documento que el backend puede ligar a una orden de compra.
 *
 * NO se comparte con `PedidoDocumento` (`orders/interfaces/order.interface.ts`),
 * que tiene la MISMA forma de campos pero un universo de `tipo` distinto
 * (`orden_bordado`, `cotizacion`, `packing`…): son dos grafos de documentos
 * diferentes y unificarlos permitiría escribir un `tipo` imposible en el otro
 * lado. Si un día convergen, se unifican entonces.
 */
export type TipoDocumentoOC =
  | "pedido"
  | "solicitud_compra"
  | "recepcion"
  | "factura_proveedor"
  | "movimiento_inventario";

/** Documento relacionado con la orden de compra, resuelto por el backend. */
export interface DocumentoLigado {
  id: number;
  tipo: TipoDocumentoOC;
  label: string;
  folio: string;
  fecha: string | null;
  estatus: string | null;
}

//
// ─── Orden de compra ────────────────────────────────────────────────────────
//

/**
 * Un requisito que le falta a la orden para confirmarse (`faltantes_autorizar`),
 * con el nombre exacto del backend (`FaltantesAutorizarEnum`): `renglones` (no
 * tiene), `proveedor`, `precio` (algún renglón en 0 o menos; no dice cuál),
 * `almacen` (destino) y `tipo_cambio` (moneda distinta de MXN sin él).
 */
export type FaltanteAutorizar = "renglones" | "proveedor" | "precio" | "almacen" | "tipo_cambio";

/**
 * Orden de compra tal como la devuelven TANTO el listado
 * (`GET /compras/ordenes/`) como el detalle (`GET /compras/ordenes/{id}/`):
 * el serializer de retrieve expone esta misma cabecera y solo AÑADE las
 * relaciones anidadas (ver {@link PurchaseOrderDetail}).
 *
 * ── Campos financieros AUSENTES por rol ──────────────────────────────────────
 * `subtotal`, `descuento`, `impuestos`, `total`, `flete`, `seguros`,
 * `porcentaje_iva`, `total_iva`, `gran_total` y `a_cuenta` van marcados
 * OPCIONALES a propósito: el backend no los pone en `null`, ELIMINA la clave de
 * la respuesta cuando el usuario no tiene un rol con visibilidad financiera
 * (mismo filtro por rol que ya documenta `Order` en el pedido 360°). Un importe
 * ausente no es cero: formatearlo con `Number()` daría `$NaN`. Usar siempre
 * `formatMoneyValueOrDash` (`@/src/utils/formatCurrency`), que devuelve "—".
 */
export interface PurchaseOrder {
  id: number;
  /**
   * Folio de la orden. `null` mientras el backend no lo asigna. Suele ocurrir
   * en estatus 2 (pendiente a confirmar), pero NO es exclusivo de ese estatus:
   * en datos reales hay órdenes sin folio en 3 (autorizada, p. ej. la OC 160)
   * y en 6 (cancelada), así que no debe asumirse que una orden confirmada o
   * más avanzada siempre trae folio. Cualquier render debe llevar respaldo
   * (`?? "—"`, o `Orden #{id}` cuando es el título de la vista): sin él, un
   * folio nulo deja un `<button>` de folio SIN contenido, que colapsa a 0×0 px
   * y queda invisible e inclicable.
   */
  folio: string | null;
  /**
   * Opcional en el alta y la edición: el backend guarda `""` como `null`, así
   * que una orden sin referencia llega con `null`.
   */
  referencia: string | null;
  fecha_oc: string;
  fecha_entrega_estimada: string | null;
  fecha_autorizacion: string | null;
  fecha_vencimiento: string | null;
  estatus: number;
  estatus_label: string;
  tipo: string;
  total_piezas: number;
  /**
   * Progreso de recepción calculado por el backend (recepciones no canceladas).
   * Opcionales: llegaron después; las piezas vienen como string decimal
   * ("5.0000") y `progreso_pct` de 0 a 100.
   */
  piezas_recibidas?: string | null;
  piezas_pendientes?: string | null;
  progreso_pct?: number | null;
  observaciones: string | null;
  /**
   * Motivo capturado al cancelar la orden (`POST ordenes/{id}/cancelar/`),
   * solo lectura. Llega TANTO en el listado como en el detalle (verificado
   * contra el backend); `null` cuando la orden no está cancelada.
   */
  motivo_cancelacion: string | null;
  /**
   * Saldo cerrado (`POST ordenes/{id}/cerrar-saldo/`, nucleo-erp#1353, EC-947):
   * una OC parcialmente recibida, o con todo lo recibido rechazado (EC-1163),
   * que se dio por terminada queda en estatus 5 (Recibida) con
   * `saldo_cerrado: true`. Solo lectura, en listado y detalle. Opcionales: una
   * respuesta sin ellos (otra acción, caché anterior) se lee como saldo abierto. `cerrada_por` es solo el id del usuario (sin nombre):
   * no se muestra.
   */
  saldo_cerrado?: boolean;
  motivo_cierre?: string;
  fecha_cierre?: string | null;
  cerrada_por?: number | null;
  /**
   * El pedido de origen se canceló con la OC ya autorizada o parcialmente
   * recibida (`POST ventas/pedidos/{id}/cancelar/`, nucleo-erp#1357): la OC no
   * se cancela sola, queda marcada para que compras decida. Solo lectura, en
   * listado y detalle. Opcionales: una respuesta sin ellos se lee como no
   * marcada. `fecha_pedido_cancelado` es fecha y hora ISO.
   */
  pedido_cancelado?: boolean;
  fecha_pedido_cancelado?: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string;

  // ── Relaciones (id crudo + nombre resuelto) ───────────────────────────────
  empresa: number;
  empresa_nombre: string;
  sucursal: number;
  sucursal_nombre: string;
  /**
   * Dirección de entrega para el proveedor (EC-796): la de la sucursal de la
   * OC, en una línea; `null` si la sucursal no tiene ninguna capturada.
   */
  sucursal_direccion: string | null;
  /** Teléfono de la sucursal. Puede llegar `""` (no capturado): tratarlo como `null`. */
  sucursal_telefono: string | null;
  /**
   * Almacén destino de la recepción (EC-796), id crudo; `null` si no se eligió
   * (OC anteriores a este campo). WMS lo preselecciona al recibir.
   */
  almacen: number | null;
  almacen_nombre: string | null;
  proveedor: number;
  /**
   * Nombre del proveedor, resuelto por el backend. `null` cuando la orden no
   * tiene proveedor: el FK es `SET_NULL` y `get_proveedor_nombre` devuelve
   * `None` si `proveedor_id` es falsy. Renderizar siempre con respaldo.
   */
  proveedor_nombre: string | null;
  /**
   * Correo del proveedor. Puede ser `null` cuando no hay proveedor asignado O
   * cuando el proveedor no tiene correo capturado — validar presencia antes de
   * habilitar el envío.
   */
  proveedor_correo: string | null;
  usuario: number;
  usuario_nombre: string;
  moneda: number;
  /** Código ISO 4217 ("MXN", "USD"). Es el que consume `Intl`/`formatCurrency`. */
  moneda_codigo: string;
  /**
   * Símbolo capturado en el catálogo de monedas ("$", "US$"). `null` cuando no
   * se capturó. NO se usa para formatear —`Intl` deriva el símbolo del código—;
   * queda disponible para etiquetas donde se quiera mostrar el símbolo suelto.
   */
  moneda_simbolo: string | null;
  /**
   * Pesos por unidad de `moneda` (#809), decimal en texto con 6 decimales
   * ("18.500000"). `null` en MXN y en órdenes en otra moneda guardadas antes de
   * que existiera. No es un importe: lo ven todos los roles.
   */
  tipo_cambio: string | null;
  solicitud_compra: number | null;
  /**
   * FK LEGADO de un solo pedido. Una orden puede ligar VARIOS pedidos (ver
   * `pedidos`); este campo solo refleja uno de ellos y no tiene por qué
   * coincidir con `pedidos[0]`. No lo uses para mostrar los pedidos de la
   * orden ni lo mandes al guardar: usa `pedidos` / `pedidos_vinculados`.
   */
  pedido: number | null;
  /** Folio del pedido LEGADO (`pedido`); doblemente nullable. Ver `pedido`. */
  pedido_folio: string | null;
  /** Pre-orden de producción que originó la OC (faltantes de material), o `null`. */
  pre_orden_id?: number | null;
  /** Pre-órdenes que surte la OC (consolidada o del flujo anterior). */
  pre_ordenes?: number[];
  /**
   * Ids de TODOS los pedidos ligados a la orden (`[]` si ninguno). El backend
   * NO garantiza su orden: no hay un pedido "principal".
   */
  pedidos: number[];
  /** Los mismos pedidos que `pedidos`, ya con su folio. Mismo aviso de orden. */
  pedidos_vinculados: PedidoVinculadoOC[];
  tipo_compra: TipoCompra;
  /** Etiqueta del backend para `tipo_compra` ("Materia prima"/"Producto terminado"). */
  tipo_compra_label: string;
  /**
   * Lo que `aceptar/` le pediría hoy a la orden (nucleo-erp#1882, EC-1142), en
   * el orden en que lo revisa: `[]` se puede confirmar; `null` su estatus ya no
   * se confirma (solo Borrador y Pendiente dan lista). Viene en el listado, el
   * detalle y el `orden_compra` de alta, edición y `desde-necesidades/`; no en
   * la respuesta de `aceptar/`. Opcional: sin el campo no se bloquea nada.
   */
  faltantes_autorizar?: FaltanteAutorizar[] | null;

  // ── Financieros — pueden faltar por rol, ver el bloque del docstring ──────
  subtotal?: string;
  descuento?: string;
  impuestos?: string;
  total?: string;
  flete?: string;
  seguros?: string;
  porcentaje_iva?: string;
  total_iva?: string;
  gran_total?: string;
  a_cuenta?: string;
}

//
// ─── Detalle de la orden de compra ──────────────────────────────────────────
//

/**
 * Un renglón de producto dentro del detalle de la orden de compra.
 *
 * `precio`, `descuento` e `importe` son opcionales por el MISMO filtro de rol
 * que los financieros de la cabecera (ver {@link PurchaseOrder}): la clave se
 * elimina de la respuesta, no llega en `null`.
 */
export interface PurchaseOrderDetalle {
  /** PK del renglón (no del producto) — la usa `key` al renderizar la tabla. */
  id: number;
  /** Id del producto del catálogo — expuesto por `OrdenCompraDetalleReadSerializer`. */
  producto_id: number;
  /** Nombre del producto en el catálogo. `descripcion` es el texto capturado en la orden. */
  producto_nombre: string;
  /**
   * Variante (SKU) comprada: solo en renglones de producto terminado capturados
   * por SKU (EC-657). `null` en materia prima y en los renglones de PT
   * anteriores a la compra por SKU, igual que su color y su talla.
   */
  producto_variante_id: number | null;
  producto_variante_sku: string | null;
  /**
   * Códigos del PRODUCTO (no de la variante); opcionales, `null` si no tiene.
   * Identifican la materia prima, que no tiene SKU. `producto_cod_proscai` es
   * el que reconoce el operario.
   */
  producto_codigo?: string | null;
  producto_cod_proscai?: string | null;
  /** NOMBRE del color de la variante (no su id); `null` sin variante (EC-684). */
  producto_variante_color: string | null;
  /** NOMBRE de la talla de la variante (no su id); `null` sin variante o sin talla. */
  producto_variante_talla: string | null;
  /** `null=True` en el backend: un renglón capturado sin descripción llega `null`. */
  descripcion: string | null;
  cantidad: number;
  piezas: number;
  precio?: string;
  descuento?: string;
  importe?: string;
}

/**
 * Recepción embebida en la respuesta de detalle de la orden de compra
 * (`recepciones[]` de GET /compras/ordenes/{id}/). Su forma es la de la
 * respuesta del recurso dedicado GET /compras/recepciones/{id}/ salvo el folio
 * del origen (`orden_compra_folio`/`op_folio`, EC-879), que el anidado no trae:
 * ya está dentro de su OC. Por eso se reutiliza {@link ReceiptDetail} sin esos
 * dos campos — incluye el mismo arreglo anidado `detalles: ReceiptDetailLine[]`
 * (vacío cuando la recepción aún no registra líneas).
 */
export type PurchaseOrderReceipt = Omit<ReceiptDetail, "orden_compra_folio" | "op_folio">;

/**
 * Respuesta del endpoint GET /compras/ordenes/{id}/.
 *
 * La cabecera es la MISMA que la del listado ({@link PurchaseOrder}); el
 * retrieve solo añade lo de aquí abajo. `fecha_vencimiento`, `tipo`,
 * `total_piezas` y los financieros SÍ viven en la base porque el listado los
 * trae igual — se verificó campo por campo contra la respuesta real.
 *
 * `pedido_vinculado` y `documentos`, en cambio, son EXCLUSIVOS del retrieve:
 * el serializer del listado no los expone (verificado contra producción,
 * comparando las claves de `GET /compras/ordenes/` con las de
 * `GET /compras/ordenes/{id}/`). Declararlos en la base haría creer que una
 * fila del listado puede enlazar a su pedido, y ahí siempre serían `undefined`.
 */
export interface PurchaseOrderDetail extends PurchaseOrder {
  detalles: PurchaseOrderDetalle[];
  /** Recepciones (parciales o totales) generadas contra esta orden; `[]` si no hay ninguna. */
  recepciones: PurchaseOrderReceipt[];
  /**
   * Solo el pedido del FK LEGADO (`pedido`), no todos los ligados: para
   * mostrar los pedidos de la orden usa `pedidos_vinculados`.
   */
  pedido_vinculado: PedidoVinculado | null;
  /** Documentos relacionados; `[]` cuando la orden no tiene ninguno. */
  documentos: DocumentoLigado[];
}

//
// ─── Actualización de la orden de compra (PUT) ──────────────────────────────
//

/**
 * Campos editables del encabezado de la orden, derivados de {@link PurchaseOrder}
 * vía `Pick`. Se omiten los campos generados por el servidor (id, folio, estatus,
 * totales, fechas de auditoría, etc.), incluida `fecha_oc`: la fija el servidor
 * al crear la orden y el PUT la ignora. `fecha_vencimiento` va siempre
 * ("yyyy-mm-dd" o `null` para borrarla).
 *
 * - `pedidos` va SIEMPRE: reemplaza la lista completa (`[]` desliga todos,
 *   incluido el FK legado). El campo legado `pedido` nunca se manda.
 * - `tipo_compra` es opcional: se OMITE cuando la orden ya tiene folio (el
 *   backend rechaza cambiarlo y el formulario lo bloquea).
 */
export type UpdatePurchaseOrderHeader = Pick<
  PurchaseOrder,
  | "referencia"
  | "fecha_vencimiento"
  | "observaciones"
  | "sucursal"
  | "proveedor"
  | "moneda"
  | "pedidos"
> & {
  tipo_compra?: TipoCompra;
  /**
   * Almacén destino (EC-796). Solo se manda cuando CAMBIÓ respecto de la orden
   * cargada (`null` lo quita): reenviar uno que quedó inactivo hace que el
   * backend rechace el PUT completo, y omitirlo lo deja como está.
   */
  almacen?: number | null;
  /**
   * Pesos por unidad de `moneda` (#809). Solo fuera de MXN, donde el backend
   * lo exige si la orden no tiene uno guardado; en MXN no se manda.
   */
  tipo_cambio?: string;
};

/**
 * Cuerpo de la petición `PUT /compras/ordenes/{pk}/`.
 *
 * Refleja la forma del alta: encabezado editable + arreglo de renglones
 * (`detalles`), de modo que los productos se actualizan junto con el encabezado.
 * Los items reutilizan {@link PurchaseOrderDetalleItem} (la misma forma que el
 * detalle del POST de onboarding: `producto` o `producto_variante`,
 * `cantidad`, `precio`, `descripcion`).
 *
 * No existe un `CreatePurchaseOrderBody` equivalente al que aliasar: el alta usa
 * un POST de onboarding en dos partes (`{ orden_compra }` y `{ orden_compra_id,
 * detalle }`), de forma anidada y distinta a este cuerpo plano.
 */
export type UpdatePurchaseOrderBody = UpdatePurchaseOrderHeader & {
  detalles: PurchaseOrderDetalleItem[];
};

//
// ─── Cancelación de la orden de compra ──────────────────────────────────────
//

/**
 * Cuerpo de `POST /compras/ordenes/{id}/cancelar/`. El motivo es obligatorio:
 * en blanco el backend responde 400 con
 * `{ "motivo_cancelacion": "El motivo de cancelación es requerido." }`.
 */
export interface CancelPurchaseOrderPayload {
  motivo_cancelacion: string;
}

/** Parámetros para la acción de cancelación de una orden de compra. */
export interface CancelPurchaseOrderParams {
  id: number;
  payload: CancelPurchaseOrderPayload;
}

/**
 * Lo que se LEE de la respuesta de `cancelar/`. El backend responde con la
 * forma del retrieve (`OrdenCompraRetrieveSerializer`, importes filtrados por
 * rol), pero sin la anotación de progreso: `piezas_*` y `progreso_pct` llegan
 * en `null` aunque la orden tenga recepciones. Por eso el tipo solo expone los
 * campos de la cancelación, los únicos que se escriben en la fila del listado
 * (EC-927).
 */
export type CancelPurchaseOrderResponse = Pick<
  PurchaseOrder,
  "id" | "estatus" | "estatus_label" | "motivo_cancelacion"
>;

//
// ─── Cierre de saldo de la orden de compra (EC-947) ─────────────────────────
//

/**
 * Cuerpo de `POST /compras/ordenes/{id}/cerrar-saldo/`. Sin motivo el backend
 * responde 400 `{ "motivo": "Indica por qué se cierra el saldo." }`.
 */
export interface ClosePurchaseOrderBalanceParams {
  id: number;
  motivo: string;
}

/**
 * Lo que se LEE de la respuesta de `cerrar-saldo/`: la OC con la forma del
 * retrieve (importes filtrados por rol) y, como en `cancelar/`, sin la
 * anotación de progreso. Solo se exponen los campos del cierre, los únicos que
 * se escriben en la fila del listado (EC-927).
 */
export type ClosePurchaseOrderBalanceResponse = Pick<
  PurchaseOrder,
  "id" | "estatus" | "estatus_label" | "saldo_cerrado" | "motivo_cierre" | "fecha_cierre"
>;

/**
 * Respuesta de `POST /compras/ordenes/{id}/aceptar/`: la orden ENVUELTA en
 * `orden_compra` (`OrdenCompraSerializer`). El tipo solo expone los campos de
 * la confirmación: esta respuesta NO filtra importes por rol (a diferencia del
 * listado), así que nunca se copian de aquí a la caché, y tampoco el progreso,
 * que llega en `null` (EC-927).
 */
export interface ConfirmPurchaseOrderResponse {
  orden_compra: Pick<
    PurchaseOrder,
    "id" | "estatus" | "estatus_label" | "folio" | "fecha_autorizacion"
  >;
}

/**
 * Renglón tal como lo devuelven el PUT y el POST de onboarding (ambos responden
 * con la misma función del backend): el modelo plano del detalle (FKs como
 * ids), distinto de {@link PurchaseOrderDetalle} del retrieve. Forma observada
 * contra la respuesta real del backend.
 *
 * Ojo: la variante llega como `producto_variante` (el id de la FK, por el
 * `fields="__all__"` del serializer), NO como `producto_variante_id` del
 * retrieve; sus SKU, color y talla sí llevan los mismos nombres (EC-684).
 */
export interface UpdatePurchaseOrderResponseDetalle {
  id: number;
  descripcion: string;
  cantidad: number;
  precio: string;
  descuento: string;
  importe: string;
  piezas: number;
  orden_compra: number;
  producto: number;
  producto_variante: number | null;
  producto_variante_sku: string | null;
  producto_variante_color: string | null;
  producto_variante_talla: string | null;
  solicitud_compra_detalle: number | null;
  requisicion_detalle: number | null;
  sucursal: number;
}

/**
 * Respuesta de `PUT /compras/ordenes/{pk}/` y de `POST
 * /compras/ordenes/onboarding/` (la misma función del backend): la cabecera
 * (misma forma que el listado) envuelta en `orden_compra` y los renglones en
 * `detalle`. NO es un {@link PurchaseOrder} plano. Del PUT nadie la consume:
 * tras guardar, la vista se refresca invalidando las queries.
 */
export interface UpdatePurchaseOrderResponse {
  orden_compra: PurchaseOrder;
  detalle: UpdatePurchaseOrderResponseDetalle[];
}

/** Parámetros para la acción de actualización de una orden de compra. */
export interface UpdatePurchaseOrderParams {
  pk: number;
  body: UpdatePurchaseOrderBody;
}
