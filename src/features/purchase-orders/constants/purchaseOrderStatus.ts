import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";

/**
 * Valores de `PurchaseOrder.estatus` confirmados contra el backend
 * (`OrdenCompra.estatus`). El alta normal (`POST /compras/ordenes/onboarding/`)
 * crea la orden en `PENDIENTE`; las de Necesidades de compra (`POST
 * /compras/ordenes/desde-necesidades/`) nacen en `BORRADOR`, sin precios ni
 * almacén, y pasan a `PENDIENTE` al editarlas. `CANCELADA` la asigna
 * `POST /compras/ordenes/{id}/cancelar/`; es TERMINAL (el backend rechaza
 * edición, confirmación y recepción) y la orden sigue visible en listado y
 * detalle con su `motivo_cancelacion`.
 */
export const PURCHASE_ORDER_STATUS = {
  BORRADOR: 1,
  PENDIENTE: 2,
  AUTORIZADA: 3,
  PARCIALMENTE_RECIBIDA: 4,
  RECIBIDA: 5,
  CANCELADA: 6,
} as const;

export const isPurchaseOrderDraft = (estatus: number) =>
  estatus === PURCHASE_ORDER_STATUS.BORRADOR;

export const isPurchaseOrderPending = (estatus: number) =>
  estatus === PURCHASE_ORDER_STATUS.PENDIENTE;

/** Autorizada, parcialmente recibida o recibida — orden ya avanzó más allá de pendiente. */
export const isPurchaseOrderAuthorizedOrComplete = (estatus: number) =>
  (
    [
      PURCHASE_ORDER_STATUS.AUTORIZADA,
      PURCHASE_ORDER_STATUS.PARCIALMENTE_RECIBIDA,
      PURCHASE_ORDER_STATUS.RECIBIDA,
    ] as number[]
  ).includes(estatus);

/**
 * Autorizada y con recepciones parciales registradas: la mercancía ya está
 * entrando pero la orden todavía no se cierra. Es el estado "en curso" del
 * ciclo de compra y lo consume el dashboard.
 */
export const isPurchaseOrderPartiallyReceived = (estatus: number) =>
  estatus === PURCHASE_ORDER_STATUS.PARCIALMENTE_RECIBIDA;

export const isPurchaseOrderCancelled = (estatus: number) =>
  estatus === PURCHASE_ORDER_STATUS.CANCELADA;

/**
 * Borrador o pendiente — la orden aún NO se confirma, por lo que puede
 * confirmarse o eliminarse (eliminar = borrar un error de captura; el backend
 * además lo rechaza si ya hay recepciones o facturas). Editar es una regla
 * aparte, más amplia: ver {@link isPurchaseOrderEditable}.
 */
export const isPurchaseOrderUnconfirmed = (estatus: number) =>
  isPurchaseOrderDraft(estatus) || isPurchaseOrderPending(estatus);

/**
 * Borrador, pendiente o autorizada — la orden puede EDITARSE. Editar una
 * autorizada la regresa a pendiente (el backend fija estatus 2 en todo PUT y
 * conserva el folio), así que tendrá que confirmarse de nuevo; el wizard lo
 * avisa. Recibida parcial o totalmente, o cancelada, ya no. El backend además
 * rechaza la edición si hay recepciones o facturas de proveedor, cosa que el
 * listado no expone.
 */
export const isPurchaseOrderEditable = (estatus: number) =>
  isPurchaseOrderUnconfirmed(estatus) || estatus === PURCHASE_ORDER_STATUS.AUTORIZADA;

/**
 * Por qué el DETALLE bloquea "Editar" (EC-1163), o `undefined` si no: el backend
 * rechaza la edición con cualquier recepción, también cancelada. Es el texto de
 * su `400 {"recepciones"}`. El listado no trae las recepciones y no lo sabe.
 */
export const purchaseOrderEditBlockedReason = (order: { recepciones: readonly unknown[] }) =>
  order.recepciones.length > 0
    ? "La orden tiene recepciones registradas y no puede modificarse."
    : undefined;

/**
 * Borrador, pendiente o autorizada — la orden puede CANCELARSE (queda en
 * estatus 6 con su motivo, sin borrarse). Recibida parcial o totalmente ya no:
 * hay mercancía de por medio. El backend además la rechaza si hay recepciones
 * activas o facturas de proveedor vivas, cosa que el listado no expone; ese
 * 400 llega con su mensaje al diálogo.
 */
export const isPurchaseOrderCancellable = (estatus: number) =>
  isPurchaseOrderUnconfirmed(estatus) || estatus === PURCHASE_ORDER_STATUS.AUTORIZADA;

/**
 * Parcialmente recibida (4): la única en la que el LISTADO ofrece CERRAR EL
 * SALDO (EC-947, `cerrar-saldo/`): el proveedor surtió parcial y ya no mandará
 * el resto. El backend también acepta una Autorizada con todo lo recibido
 * rechazado, pero el listado no trae con qué distinguirla: eso lo resuelve el
 * detalle ({@link isPurchaseOrderDetailBalanceClosable}). El backend además lo
 * rechaza si hay recepciones esperando calidad, cosa que el listado no expone;
 * ese 400 llega con su mensaje al diálogo.
 */
export const isPurchaseOrderBalanceClosable = (estatus: number) =>
  estatus === PURCHASE_ORDER_STATUS.PARCIALMENTE_RECIBIDA;

/** `Recepcion.EstatusRecepcion.CANCELADA`: no cuenta como mercancía recibida. */
const RECEIPT_CANCELLED = 6;

/** Lo que el detalle de la OC expone para saber si no se conservó nada de lo recibido. */
interface PurchaseOrderReceivedState {
  estatus: number;
  piezas_recibidas?: string | null;
  recepciones: readonly { estatus: number; detalles: readonly unknown[] }[];
}

/**
 * Autorizada (3) porque TODO lo que se recibió se rechazó en Calidad o se
 * devolvió al proveedor (EC-1163, `_todo_rechazado` del backend): hay alguna
 * recepción no cancelada con renglones y no queda nada recibido.
 *
 * `piezas_recibidas` es lo que descarta una orden con cuarentena inspeccionada
 * antes de EC-1155: conserva el estatus 3 de entonces, pero su cuarentena
 * cuenta como recibida y `cerrar-saldo/` la rechaza. Sin el dato no se afirma
 * nada.
 */
export const isPurchaseOrderFullyRejected = (order: PurchaseOrderReceivedState) =>
  order.estatus === PURCHASE_ORDER_STATUS.AUTORIZADA &&
  order.piezas_recibidas != null &&
  Number(order.piezas_recibidas) === 0 &&
  order.recepciones.some(
    (recepcion) => recepcion.estatus !== RECEIPT_CANCELLED && recepcion.detalles.length > 0,
  );

/** ¿El DETALLE ofrece "Cerrar saldo"? Lo del listado más el rechazo total. */
export const isPurchaseOrderDetailBalanceClosable = (order: PurchaseOrderReceivedState) =>
  isPurchaseOrderBalanceClosable(order.estatus) || isPurchaseOrderFullyRejected(order);

/**
 * Recibida (5) con `saldo_cerrado`: se dio por terminada sin recibir todo. Es
 * terminal como cualquier Recibida (no se reabre ni se cancela), pero se rotula
 * "Saldo cerrado" para no confundirla con una recibida completa.
 */
export const isPurchaseOrderBalanceClosed = (order: {
  estatus: number;
  saldo_cerrado?: boolean | null;
}) => order.estatus === PURCHASE_ORDER_STATUS.RECIBIDA && order.saldo_cerrado === true;

/** Etiqueta de una Recibida con el saldo cerrado ({@link isPurchaseOrderBalanceClosed}). */
export const PURCHASE_ORDER_BALANCE_CLOSED_LABEL = "Saldo cerrado";

/**
 * La orden sigue ABIERTA: ni cancelada ni recibida por completo, ni con el
 * saldo cerrado (que es una Recibida, {@link isPurchaseOrderBalanceClosed}).
 * Es decir, aún puede llegar mercancía o cancelarse.
 */
export const isPurchaseOrderOpen = (order: { estatus: number; saldo_cerrado?: boolean | null }) =>
  !isPurchaseOrderCancelled(order.estatus) &&
  order.estatus !== PURCHASE_ORDER_STATUS.RECIBIDA &&
  !isPurchaseOrderBalanceClosed(order);

/** Etiqueta del aviso de una OC cuyo pedido de origen se canceló (EC-951). */
export const PURCHASE_ORDER_PEDIDO_CANCELLED_LABEL = "Pedido cancelado";

/**
 * ¿El listado muestra "Pedido cancelado" junto al estatus? Solo mientras la OC
 * sigue abierta ({@link isPurchaseOrderOpen}): es lo que compras tiene que
 * decidir (cancelarla o quedarse el material). Cancelada, recibida o con el
 * saldo cerrado ya no hay nada que decidir, y una con el saldo cerrado conserva
 * solo su etiqueta "Saldo cerrado". El detalle muestra el aviso siempre.
 */
export const showsPurchaseOrderPedidoCancelled = (order: {
  estatus: number;
  saldo_cerrado?: boolean | null;
  pedido_cancelado?: boolean | null;
}) => order.pedido_cancelado === true && isPurchaseOrderOpen(order);

/** Pill del aviso "Pedido cancelado" (rosa, como lo cancelado). */
export const PURCHASE_ORDER_PEDIDO_CANCELLED_CLS =
  "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:ring-rose-500/30";

/**
 * Colores y etiquetas por estatus, en la forma `StatusBadgeConfigEntry` que
 * consume el `<StatusBadge>` compartido — antes era un `{ cls, dot }` suelto
 * sin `label`, lo que obligaba a `PurchaseOrderColumns` y
 * `PurchaseOrderDetailDialog` a reimplementar el badge a mano cada uno.
 *
 * El objeto intermedio con llaves numéricas obliga a TypeScript a exigir las 6
 * entradas (`satisfies`); lo exportado se tipa `Record<string, …>` porque
 * `StatusBadge` recibe el estatus ya convertido a string. Mismo patrón que
 * `CORTE_MANGA_ORDER_STATUS_CONFIG` y `EMBROIDERY_STATUS_CONFIG`.
 *
 * `4` (Parcialmente recibida) usa naranja y no ámbar para no confundirse con
 * `2` (Pendiente a confirmar): son dos puntos MUY distintos del ciclo y en el
 * listado conviven en pantalla.
 */
const STATUS_BY_CODE = {
  [PURCHASE_ORDER_STATUS.BORRADOR]: {
    label: "Borrador",
    cls: "bg-slate-50 text-slate-700 dark:bg-slate-500/10 dark:text-slate-300",
    dot: "bg-slate-400",
  },
  [PURCHASE_ORDER_STATUS.PENDIENTE]: {
    label: "Pendiente a confirmar",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  [PURCHASE_ORDER_STATUS.AUTORIZADA]: {
    label: "Autorizada",
    cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400",
    dot: "bg-violet-500",
  },
  [PURCHASE_ORDER_STATUS.PARCIALMENTE_RECIBIDA]: {
    label: "Parcialmente recibida",
    cls: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400",
    dot: "bg-orange-500",
  },
  [PURCHASE_ORDER_STATUS.RECIBIDA]: {
    label: "Recibida",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  [PURCHASE_ORDER_STATUS.CANCELADA]: {
    label: "Cancelada",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
    dot: "bg-rose-500",
  },
} satisfies Record<number, StatusBadgeConfigEntry>;

export const PURCHASE_ORDER_ESTATUS_CFG: Record<string, StatusBadgeConfigEntry> =
  STATUS_BY_CODE;

/** Badge neutro para estatus fuera de 1-6, rotulado con lo que mande el backend. */
const NEUTRAL_STATUS_CFG: StatusBadgeConfigEntry = {
  cls: "bg-slate-100 text-slate-600 dark:bg-slate-500/10 dark:text-slate-400",
  dot: "bg-slate-400",
};

/**
 * Entrada de badge para un estatus concreto: el COLOR sale del mapa local
 * (indexado por el entero `estatus`) y la ETIQUETA también cuando el código
 * está en 1-6. El `estatus_label` del backend entra solo como RESPALDO —para
 * códigos fuera de 1-6 que este mapa no cubre—; el entero crudo es el último
 * recurso. Mismo patrón que `corteMangaStatusEntry` y `productionOrderStatusEntry`.
 *
 * `saldoCerrado` (EC-947): una Recibida con el saldo cerrado se rotula "Saldo
 * cerrado" con el color de la Recibida. Quien no lo pasa (un endpoint que no
 * trae el campo) sigue viendo "Recibida".
 */
export const purchaseOrderStatusEntry = (
  estatus: number,
  display?: string | null,
  saldoCerrado?: boolean | null,
): StatusBadgeConfigEntry => {
  const base = PURCHASE_ORDER_ESTATUS_CFG[String(estatus)] ?? NEUTRAL_STATUS_CFG;
  if (isPurchaseOrderBalanceClosed({ estatus, saldo_cerrado: saldoCerrado })) {
    return { ...base, label: PURCHASE_ORDER_BALANCE_CLOSED_LABEL };
  }
  return { ...base, label: base.label || display?.trim() || String(estatus) };
};
