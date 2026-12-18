/**
 * Contrato de `/finanzas/cuentas-por-pagar/` (`CuentaPorPagarLecturaSerializer`
 * en listado y detalle: `fields = "__all__"` más campos calculados de solo
 * lectura). Nombres de
 * llaves EN ESPAÑOL tal cual los devuelve el backend — no traducir.
 *
 * Como en el resto de finanzas: la respuesta es un ARREGLO PLANO (la app no
 * declara paginación), los decimales llegan como STRING ("1160.00") y las fechas
 * como "YYYY-MM-DD".
 *
 * Listado y detalle (`GET /{id}/`) usan el MISMO serializer. Aun así, los
 * diálogos del listado leen el detalle (`useCuentaPorPagarDialogRecord`): con
 * filtros de servidor, una lista puede no traer la cuenta o ser vieja. Solo el alta usa otra clase (`CuentaPorPagarCreateSerializer`), que
 * vuelve de solo lectura `saldo` y `estatus` (ver `CreateCuentaPorPagarPayload`).
 *
 * Mudado desde `payments/interfaces/cuenta-por-pagar.interface.ts` (EC-133):
 * `payments` lo importa de aquí, igual que hace con `banks`.
 */

/**
 * Estatus de una cuenta por pagar, tal cual el enum del backend
 * (`CuentaPorPagar.EstatusCxP`).
 *
 * NO incluye `Vencida`: no es un estado persistido. El `estatus` solo sigue al
 * saldo, así que una cuenta vencida se sigue leyendo `Pendiente` o `Parcial`; lo
 * vencido se DERIVA de `fecha_vencimiento` y `saldo` (en el servidor, con
 * `?vencidas=true`). En esta app es una marca de la vista, nunca un valor de
 * este tipo.
 */
export type CxPEstatus = "Pendiente" | "Parcial" | "Pagada" | "Cancelada";

export interface CuentaPorPagar {
  id: number;
  /** FK a `nucleo.Empresa`. La resuelve el backend; el cliente la LEE, nunca la envía. */
  empresa: number;
  /** FK a `terceros.Proveedor`. */
  proveedor: number;
  /** FK a `finanzas.FacturaProveedor`. Una factura origina UNA sola CxP. */
  factura_proveedor: number;
  /** Calculado (`source="proveedor.nombre"`), solo lectura. */
  proveedor_nombre: string | null;
  /** Calculado (`source="factura_proveedor.folio"`), solo lectura. */
  factura_proveedor_folio: string | null;
  /** Calculado (`source="factura_proveedor.moneda_id"`), solo lectura. */
  moneda_id: number | null;
  /** Calculado (`source="factura_proveedor.moneda.codigo_iso"`), solo lectura. */
  moneda_codigo: string | null;
  /**
   * Pesos por unidad de la moneda, copiado de la factura al nacer la cuenta
   * (nucleo-erp#1854), decimal en texto. Solo lectura. `null` en MXN, en las
   * cuentas anteriores a ese campo y si la factura es de otra empresa.
   */
  tipo_cambio: string | null;
  /**
   * Sucursal de la factura de proveedor (nucleo-erp#1634): un pago es de UNA
   * sola (EC-874). Los tres son `null` solo si la factura es de otra empresa
   * (#1518, igual que `moneda_id`). También vienen en las escrituras.
   */
  sucursal_id: number | null;
  sucursal_nombre: string | null;
  sucursal_codigo: string | null;
  /** Fecha "YYYY-MM-DD". `auto_now_add` en el modelo, así que nunca es nula. */
  fecha_emision: string;
  /** Fecha "YYYY-MM-DD", o `null` si la cuenta no tiene vencimiento. */
  fecha_vencimiento: string | null;
  /** Decimal en string. */
  total: string;
  /** Decimal en string. Es el TECHO de lo que puede aplicarse a esta CxP. */
  saldo: string;
  estatus: CxPEstatus;
  /** Calculado por el backend (`total − saldo`), decimal en string. */
  total_pagado: string;
  /**
   * ¿Tiene alguna línea de pago ligada, también de pagos ocultos con
   * `activo=False`? (nucleo-erp#1414, EC-974). Es la regla del `DELETE`: `true`
   * la cancela (con motivo), `false` la borra. Opcional: un backend anterior no
   * lo manda.
   */
  tiene_pagos?: boolean;
  /**
   * `factura_proveedor.subtotal` (EC-1014), decimal en string. `null` si la
   * factura es de otra empresa. Se muestra tal cual: con descuento,
   * `subtotal + impuestos` no da el `total`, así que nunca se deriva uno de otro.
   */
  subtotal: string | null;
  /**
   * `factura_proveedor.descuento` (nucleo-erp#1766), decimal en string; `"0.00"`
   * sin descuento. Mismo `null` que `subtotal`. `subtotal` va antes del
   * descuento y `total` ya lo resta: `total = subtotal - descuento + impuestos`.
   */
  descuento: string | null;
  /** `factura_proveedor.impuestos`: el IVA (EC-1014). Mismo `null` que `subtotal`. */
  impuestos: string | null;
  /**
   * Id de `OrdenCompra.usuario` de la factura (EC-1014). `null` en las de
   * maquila (con SM, aunque tengan OC), sin OC o con la OC de otra empresa.
   * Es el valor que filtra `?responsable=` (EC-1021).
   */
  responsable: number | null;
  /** Nombre del responsable (o su correo si no tiene nombre); `null` igual que `responsable`. */
  responsable_nombre: string | null;
  /** Fecha "YYYY-MM-DD" del último pago, o `null` si aún no hay pagos. */
  fecha_ultimo_pago: string | null;
  observaciones: string | null;
  created_at: string | null;
  /** `auto_now` sin `null=True` en el modelo. */
  updated_at: string;
}

/**
 * Respuesta de las ESCRITURAS (`POST`; también `PUT`/`PATCH`, que esta app no
 * usa): `CuentaPorPagarSerializer`, sin los campos que EC-1014 solo agrega a
 * listado y detalle. Quien necesite importes o responsable relee la cuenta.
 */
export type CuentaPorPagarEscritura = Omit<
  CuentaPorPagar,
  "subtotal" | "descuento" | "impuestos" | "responsable" | "responsable_nombre"
>;

/**
 * Orden del listado. El backend solo acepta los campos de su orden por defecto
 * (`-fecha_emision,-id`); cualquier otro valor se ignora en silencio y se aplica
 * ese default.
 */
export type CuentaPorPagarOrdering =
  | "fecha_emision"
  | "-fecha_emision"
  | "id"
  | "-id";

/**
 * Parámetros de `GET /finanzas/cuentas-por-pagar/`, todos opcionales —Axios
 * omite las llaves `undefined`—. Se declara el nombre principal de cada filtro
 * (el de las llaves de sus `400`); el `get_queryset` acepta además los alias
 * `proveedor_id`, `moneda_id`, `factura_proveedor_id`, `fecha_desde` y
 * `fecha_hasta`, que no se repiten aquí para no tener dos llaves con el mismo
 * efecto.
 *
 * La pantalla de CxP envía las fechas, el proveedor y el responsable
 * (`ACCOUNTS_PAYABLE_TABLE`); el selector de Pagos, el proveedor y
 * `saldo_pendiente`.
 */
export interface CuentaPorPagarQueryParams {
  /** Límite inferior INCLUSIVO de `fecha_emision`, "YYYY-MM-DD". Mal formada → 400. */
  fecha_inicio?: string;
  /** Límite superior INCLUSIVO de `fecha_emision`. Un rango invertido → 400. */
  fecha_fin?: string;
  proveedor?: number;
  /**
   * `OrdenCompra.usuario` de la factura (EC-1021), con la regla de `responsable`:
   * nunca trae una de maquila. No hay valor para "sin responsable".
   */
  responsable?: number;
  /**
   * Un solo valor: el backend no admite "Pendiente O Parcial" en una llamada.
   * Se valida desde nucleo-erp#1601: un valor fuera del catálogo responde 400.
   */
  estatus?: CxPEstatus;
  /** `true` → solo cuentas con `saldo > 0` que no estén `Cancelada`. */
  saldo_pendiente?: boolean;
  /**
   * `true` → solo cuentas vencidas: `fecha_vencimiento` NO nula y ANTERIOR a hoy
   * (estricto: la que vence hoy aún no cuenta), `saldo > 0` y estatus distinto de
   * `Cancelada`. Es la única forma de pedir lo vencido al servidor: no existe
   * `estatus=Vencida`.
   */
  vencidas?: boolean;
  /** Búsqueda parcial (`icontains`) sobre el folio de la FACTURA de proveedor. */
  folio?: string;
  /** FK a la moneda de la factura de proveedor. */
  moneda?: number;
  factura_proveedor?: number;
  ordering?: CuentaPorPagarOrdering;
}

/**
 * Fila de la tabla de CxP: la cuenta del listado con los campos del vencimiento
 * calculados contra "hoy" (el día del backend, `useBackendToday`).
 */
export interface CuentaPorPagarRow extends CuentaPorPagar {
  /**
   * `sucursal_id` con la llave que leen `createSucursalColumn` y
   * `sucursalHeaderFilter` (la de pagos y cobros, EC-866).
   */
  sucursal: number | null;
  /** Días de atraso (`hoy − fecha_vencimiento`), 0 si aún no vence. */
  dias_vencido: number;
  /** `isCuentaPorPagarVencida`: la regla de `?vencidas=true` del backend. */
  esta_vencida: boolean;
}

/**
 * Cuerpo de `POST /finanzas/cuentas-por-pagar/` (alta manual).
 *
 * Tipo SEPARADO del de lectura a propósito: es la costura entre los valores del
 * formulario y lo que viaja al API (ver `utils/buildCuentaPorPagarPayload.ts`).
 *
 *  - `proveedor` y `total` DEBEN coincidir con los de la factura elegida: el
 *    serializer los cruza y responde 400 en la llave `proveedor` o `total`. En
 *    esta UI se derivan de la factura, así que coinciden por construcción.
 *  - NO lleva `saldo` ni `estatus`: son de solo lectura en el alta y la cuenta
 *    nace con `saldo = total` y `Pendiente`. Mandarlos sugeriría que el cliente
 *    controla valores que el backend descarta.
 *  - NO lleva `empresa` (la resuelve el servidor) ni `fecha_emision`
 *    (`auto_now_add`) ni `fecha_ultimo_pago` (la mueven los pagos).
 *  - `fecha_vencimiento` es OPCIONAL y, cuando viaja, es una fecha real. Si la
 *    llave se omite —o llega `null`— el backend copia la de la factura. Por eso
 *    se OMITE en vez de mandar `null`: un `null` se leería como "sin
 *    vencimiento", y no es lo que ocurre.
 */
export interface CreateCuentaPorPagarPayload {
  proveedor: number;
  factura_proveedor: number;
  /** Decimal en string; debe ser igual a `total` de la factura de proveedor. */
  total: string;
  fecha_vencimiento?: string;
  observaciones: string | null;
}
