// Modelo de dominio de Cuentas por Cobrar (CxC), alineado con el contrato del
// backend `GET /finanzas/cuentas-por-cobrar/`. Los nombres en español de las
// llaves se conservan tal cual del API — no traducir. Los importes llegan como
// strings decimales ("1160.00") y las fechas como strings ISO; la vista los
// parsea con los helpers de `utils/` para calcular KPIs, antigüedad y días de
// atraso.

import type { CurrencyTotal } from "@/src/utils/currencyTotals";

/**
 * Estatus de una cuenta por cobrar: el enum COMPLETO del backend
 * (`CuentaPorCobrar.EstatusCxC`). "Vencida" NO es un estatus: se deriva por
 * fecha (`isCuentaVencida`), igual que el filtro `?vencidas=` del backend.
 */
export type CxCEstatus = "Pendiente" | "Parcial" | "Pagada" | "Cancelada";

/**
 * Por qué una CxC no admite cobros (`CuentaPorCobrar.MotivoNoCobrable`,
 * nucleo-erp#1328). El backend devuelve la PRIMERA que aplica, en este orden.
 */
export type MotivoNoCobrable =
  | "CXC_CANCELADA"
  | "FACTURA_CANCELADA"
  | "CFDI_CANCELADO"
  | "CANCELACION_SOLICITADA"
  | "CANCELACION_EN_CURSO"
  | "CFDI_PENDIENTE"
  | "SALDO_CERO";

/** Elemento de la respuesta de `GET /finanzas/cuentas-por-cobrar/`. */
export interface CuentaPorCobrar {
  id: number;
  /** `null` en cuentas viejas sin empresa propia (el backend las acota por la de su factura). */
  empresa_id: number | null;
  cliente: number;
  cliente_nombre: string;
  factura_id: number;
  /** `null` si la factura no tiene folio. */
  factura_folio: string | null;
  /**
   * `null` cuando la factura es de otra empresa: el serializer la oculta
   * (`CAMPOS_FACTURA_AJENA`, como en CxP #1518).
   */
  moneda_id: number | null;
  moneda_codigo: string;
  /**
   * Sucursal de la factura (nucleo-erp#1634): un cobro es de UNA sola (EC-874).
   * Los tres son `null` solo si la factura es de otra empresa
   * (`CAMPOS_FACTURA_AJENA`, igual que `moneda_id`).
   */
  sucursal_id: number | null;
  sucursal_nombre: string | null;
  sucursal_codigo: string | null;
  /** Fecha ISO `YYYY-MM-DD`. */
  fecha_emision: string;
  /** Fecha ISO `YYYY-MM-DD`, o `null` si la cuenta no tiene vencimiento. */
  fecha_vencimiento: string | null;
  /** Importe total de la factura (string decimal). */
  total: string;
  /** Saldo pendiente por cobrar (string decimal). */
  saldo: string;
  estatus: CxCEstatus;
  referencia: string | null;
  /** Fecha ISO `YYYY-MM-DD` del último pago (un `DateField`), o `null` si aún no hay cobros. */
  fecha_ultimo_pago: string | null;
  observaciones: string | null;
  created_at: string;
  updated_at: string;
  // Estado del CFDI de la factura (nucleo-erp#1187, EC-928). Opcionales: el
  // esquema desplegado los marca obligatorios, pero sin ellos la CxC se trata
  // como antes y el backend sigue rechazando el cobro al aplicarlo.
  /** CFDI ya cancelado ante el SAT. */
  factura_cfdi_cancelado?: boolean;
  /** Cancelación solicitada; falta que el receptor la acepte. */
  factura_cfdi_cancelacion_solicitada?: boolean;
  /** Facturama no confirmó el timbrado de la factura. */
  factura_cfdi_pendiente?: boolean;
  /**
   * ¿Admite un cobro al aplicarlo? Es `motivo_no_cobrable === null`: `false` con
   * saldo en 0, CxC `Cancelada`, factura cancelada o en cancelación, o con
   * timbrado pendiente. Ver `getCxcCobroEligibility`.
   */
  cobrable?: boolean;
  // Causa exacta de `cobrable: false` (nucleo-erp#1328, EC-938). Opcionales: sin
  // ellos la regla vuelve a decidir con los campos del CFDI de arriba.
  /** `null` si la CxC admite cobros. */
  motivo_no_cobrable?: MotivoNoCobrable | null;
  /** Texto corto de la causa («CFDI pendiente de timbrar»); `null` si admite cobros. */
  motivo_no_cobrable_display?: string | null;
}

/**
 * Elemento del LISTADO (`CuentaPorCobrarListSerializer`, EC-1014): la CxC más
 * datos de su factura. Solo el listado los trae (el detalle anida la factura).
 * Todos son `null` si la factura es de otra empresa (datos legados).
 */
export interface CuentaPorCobrarList extends CuentaPorCobrar {
  /** `factura.subtotal` (string decimal). */
  subtotal: string | null;
  /**
   * `factura.descuento` (string decimal, nucleo-erp#1601); `"0.00"` sin
   * descuento. `subtotal` va antes del descuento y `total` ya lo resta:
   * `total = subtotal - descuento + impuestos`.
   */
  descuento: string | null;
  /** `factura.impuestos`: el IVA (string decimal). */
  impuestos: string | null;
  /** UUID del CFDI de la factura; `null` sin timbrar. */
  factura_cfdi_uuid: string | null;
  /**
   * Id del vendedor de su factura, con la regla de `facturas/`: el de la
   * cotización del pedido o, si no hay, el asignado al cliente. Es el valor que
   * filtra `?vendedor=` (EC-1016).
   */
  vendedor: number | null;
  /** Nombre del vendedor (o su correo si no tiene nombre). */
  vendedor_nombre: string | null;
}

/**
 * Parámetros de consulta (todos opcionales) de `GET /finanzas/cuentas-por-cobrar/`.
 * Axios omite las llaves `undefined`, así que solo se envían las que se fijan.
 * La pantalla de CxC envía las fechas, el cliente y el vendedor
 * (`ACCOUNTS_RECEIVABLE_TABLE`); el resto lo envían los selectores de CxC de
 * Cobros (`useCobrableCxcs`) y de Notas de crédito.
 */
export interface CuentaPorCobrarQueryParams {
  /** `YYYY-MM-DD`, incluida: sobre `fecha_emision` de la CxC. */
  fecha_inicio?: string;
  /** `YYYY-MM-DD`, incluida. Un rango invertido → 400 en `fecha_fin`. */
  fecha_fin?: string;
  cliente?: number;
  cliente_id?: number;
  /** Vendedor de la factura (EC-1016); no hay valor para "sin vendedor". */
  vendedor?: number;
  estatus?: CxCEstatus;
  /** `true` → solo cuentas con `saldo > 0` que no estén `Cancelada`. */
  saldo_pendiente?: boolean;
  /** `true` → solo cuentas vencidas con saldo pendiente. */
  vencidas?: boolean;
  /** FK a `nucleo.Moneda`: solo cuentas cuya factura está en esa moneda (`factura__moneda_id`). */
  moneda?: number;
}

/**
 * Fila de la tabla de CxC: la cuenta del listado enriquecida con los campos
 * derivados que solo existen en la vista —un folio legible formateado a partir
 * del `id` (el backend no expone folio propio de la CxC) y los días de atraso
 * calculados contra "hoy"—.
 */
export interface CuentaPorCobrarRow extends CuentaPorCobrarList {
  /** Folio de presentación derivado del `id` real (p. ej. `CXC-00022`). */
  folio_cxc: string;
  /**
   * `sucursal_id` con la llave que leen `createSucursalColumn` y
   * `sucursalHeaderFilter` (la de pagos y cobros, EC-866).
   */
  sucursal: number | null;
  /** Días de atraso (`hoy − fecha_vencimiento`), 0 si aún no vence. */
  dias_vencido: number;
  /**
   * ¿La cuenta está vencida según la definición única `isCuentaVencida`
   * (saldo abierto, no Pagada/Cancelada y vencimiento ya pasado)? Es el mismo
   * criterio que alimenta el KPI "Vencido", la antigüedad y la alerta, de modo
   * que la fila nunca contradice a los agregados.
   */
  esta_vencida: boolean;
}

/**
 * KPIs derivados que alimentan las tarjetas del encabezado. Los importes van
 * POR MONEDA (EC-601): cada uno lista TODAS las monedas del conjunto cargado,
 * en el mismo orden (`currencyTotals`), con 0 en las que no aportan.
 */
export interface CxCKpis {
  /** Suma de `saldo` de todas las cuentas (las de saldo 0 no aportan). */
  totalPorCobrar: CurrencyTotal[];
  /** Suma de `saldo` de las cuentas vencidas (ver `isCuentaVencida`). */
  totalVencido: CurrencyTotal[];
  /** Suma de `saldo` de las cuentas por vencer en los próximos 30 días. */
  porVencer30: CurrencyTotal[];
  /** Aproximación del cobrado en el mes en curso (ver `computeCxcKpis`). */
  cobradoEsteMes: CurrencyTotal[];
  /** Número de cuentas vencidas de todas las monedas (un conteo sí se suma). */
  cuentasVencidas: number;
}

/** Rango de antigüedad de saldos vencidos (importe en la moneda de su grupo). */
export interface AgingBucket {
  key: string;
  label: string;
  count: number;
  amount: number;
}

/** Antigüedad de saldos vencidos de UNA moneda: sus rangos y su total. */
export interface AgingByCurrency {
  /** Código ISO de la moneda (`moneda_codigo`); `null` si la cuenta no lo trae. */
  moneda: string | null;
  /** Suma de los rangos (= `totalVencido` de esa moneda). */
  total: number;
  buckets: AgingBucket[];
}
