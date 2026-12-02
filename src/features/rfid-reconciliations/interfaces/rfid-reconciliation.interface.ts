import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";

// ── Encuadre RFID de recepción ────────────────────────────────────────────────
// `/compras/recepcion-rfid-encuadres/` (nucleo-erp#1353 y #1442, EC-961): conteo
// de etiquetas leídas contra una OC u OP ANTES de la recepción formal. Aceptarlo
// solo valida el conteo: no crea `Recepcion` ni mueve inventario.
//
// Una forma por respuesta (EC-998, nucleo-erp#1485), todas sobre la cabecera:
// - `aceptar/` y `cancelar/`: solo la cabecera;
// - `GET {id}/?sin_lecturas=1`: cabecera y `resumen`;
// - el alta y `GET {id}/`: además `lecturas[]`;
// - el listado: cabecera y sus totales planos.
// Los decimales viajan como texto. Los `GET` piden `R-WMS-RECEPCIONES` y las
// escrituras `C-WMS-RECEPCIONES`.

/** `RecepcionRFIDEncuadre.Estatus`: se crea PENDIENTE; ACEPTADO y CANCELADO no vuelven. */
export type RfidReconciliationEstatus = "PENDIENTE" | "ACEPTADO" | "CANCELADO";

/** Origen del encuadre: una OC o una OP (nunca una SM). */
export type RfidReconciliationTipoOrigen = "OC" | "OP";

/**
 * Por qué una lectura por EPC quedó sin asignar (EC-982): el EPC no es de una
 * etiqueta impresa por el ERP en la empresa, o la etiqueta no tiene producto.
 */
export type RfidReadMotivo = "epc_no_registrado" | "etiqueta_sin_producto";

/**
 * Una etiqueta leída. Por EPC (EC-982) se resuelve por la etiqueta que imprimió
 * el ERP; las lecturas viejas por `codigo_tag` se resolvían por SKU o código.
 */
export interface RfidReconciliationRead {
  id: number;
  /** El EPC canónico de la etiqueta (o el EPC normalizado si no está registrado). */
  codigo_tag: string;
  /** = `codigo_tag` si la lectura llegó por `epc`; `null` si llegó por `codigo_tag`. */
  epc?: string | null;
  /** Etiqueta impresa que corresponde al EPC; `null` si no está registrada. */
  etiqueta?: number | null;
  /** Renglón de la OC al que sumó; `null` si no se resolvió o es de OP. */
  orden_compra_detalle: number | null;
  /** Renglón de la OP al que sumó; `null` si no se resolvió o es de OC. */
  orden_produccion_detalle: number | null;
  producto: number | null;
  producto_nombre: string | null;
  producto_variante: number | null;
  /** "Producto - Color - Talla" de la variante. */
  producto_variante_nombre: string | null;
  /** Siempre "1.0000" hoy: una etiqueta es una pieza. */
  cantidad_leida: string;
  /**
   * `resolved`: si encontró producto. Por EPC además `epc_leido` (lo que mandó
   * el lector, normalizado) y, sin asignar, `motivo`.
   */
  metadata: {
    resolved?: boolean;
    tokens?: string[];
    source?: string;
    epc_leido?: string;
    motivo?: RfidReadMotivo | string;
  } & Record<string, unknown>;
  created_at: string;
}

/**
 * Lectura creada en una tanda (`creadas[]`, EC-998): la misma sin `etiqueta`,
 * `producto`, `producto_variante` ni `cantidad_leida`. Es lo que se pinta de
 * cada lectura.
 */
export type RfidReconciliationReadLight = Omit<
  RfidReconciliationRead,
  "etiqueta" | "producto" | "producto_variante" | "cantidad_leida"
>;

/** Cuerpo de una tanda de `POST {id}/lecturas/` (1 a 200 EPC). */
export interface RfidReadBatchPayload {
  epcs: string[];
}

/** Por qué una pieza de la tanda no se guardó (`rechazadas[].motivo`). */
export type RfidReadRejectionMotivo = "repetido_en_tanda" | "repetido_en_encuadre" | "en_otro_encuadre";

/** Pieza de la tanda que no se guardó; el resto de la tanda sí. */
export interface RfidRejectedReadResult {
  /** El EPC tal como se mandó. */
  epc: string;
  motivo: RfidReadRejectionMotivo;
  mensaje: string;
  /** Solo con `en_otro_encuadre`: el encuadre vigente que ya la tiene. */
  encuadre?: number;
}

/** `200` de una tanda. `rechazadas` viene en el orden en que se mandó. */
export interface RfidReadBatchResult {
  creadas: RfidReconciliationReadLight[];
  rechazadas: RfidRejectedReadResult[];
}

/**
 * Página de `GET {id}/lecturas/?limit=&offset=`, siempre por `id` ascendente
 * (`ordering` y `search` no se aplican) y de a lo más 500 lecturas.
 */
export type RfidReconciliationReadsPage = PaginatedListResponse<RfidReconciliationRead>;

/** Renglón de la OC/OP con lo esperado (ordenado − ya recibido) contra lo leído. */
export interface RfidReconciliationSummaryLine {
  detalle_id: number;
  producto_id: number | null;
  producto_nombre: string | null;
  producto_variante_id: number | null;
  producto_variante_sku: string | null;
  producto_variante_talla: string | null;
  ordenado: string;
  ya_recibido: string;
  esperado: string;
  leido: string;
  /** esperado − leído: negativo si se leyó de más. */
  diferencia: string;
}

/** Totales del encuadre, con los mismos nombres en el `resumen` y en la fila del listado. */
export interface RfidReconciliationTotals {
  total_esperado: string;
  /** Todas las lecturas, también las que no se resolvieron. */
  total_leido: string;
  /** Lecturas que no cayeron en ningún renglón de la orden. */
  total_sin_asignar: string;
  /**
   * Por renglón (nucleo-erp#1464): hay algo esperado y cada renglón llegó a lo
   * suyo; lo sin asignar o de más en otro renglón no tapa lo que falta. No
   * descarta lo leído de más. Solo informativo: aceptar no lo exige.
   */
  completo: boolean;
}

export interface RfidReconciliationSummary extends RfidReconciliationTotals {
  detalle: RfidReconciliationSummaryLine[];
}

/** Cabecera del encuadre, común a todas las respuestas; es la de `aceptar/` y `cancelar/`. */
export interface RfidReconciliationBase {
  id: number;
  tipo_origen: RfidReconciliationTipoOrigen;
  orden_compra: number | null;
  /** `null` si el encuadre es de OP (o la OC no tiene folio). */
  orden_compra_folio: string | null;
  op: number | null;
  op_folio: string | null;
  /**
   * Recepción ligada al encuadre aceptado (Nueva Recepción manda
   * `encuadre_rfid`, nucleo-erp#1441, EC-985); `null` sin ligar. Cancelar esa
   * recepción libera el encuadre (vuelve a `null` y sigue ACEPTADO).
   */
  recepcion: number | null;
  /** Folio de la recepción ligada (EC-1026); `null` sin ligar. */
  recepcion_folio: string | null;
  /**
   * Estatus NUMÉRICO de la recepción ligada (`Recepcion.EstatusRecepcion`, el
   * mismo código que el listado de recepciones); `null` sin ligar.
   */
  recepcion_estatus: number | null;
  empresa: number;
  sucursal: number;
  proveedor: number | null;
  proveedor_nombre: string | null;
  almacen: number;
  almacen_nombre: string | null;
  usuario: number;
  /** Quién lo creó (nucleo-erp#1440). */
  usuario_nombre: string | null;
  serie_codigo: string;
  /** Cuándo se creó el encuadre (el backend la fija al dar de alta). */
  fecha_recepcion: string | null;
  remision: string | null;
  factura_referencia: string | null;
  observaciones: string | null;
  estatus: RfidReconciliationEstatus;
  estatus_label: string;
  activo: boolean;
  created_at: string;
  updated_at: string;
  aceptado_por: number | null;
  aceptado_por_nombre: string | null;
  fecha_aceptacion: string | null;
  /** `""` mientras no se cancele. */
  motivo_cancelacion: string;
  fecha_cancelacion: string | null;
  cancelado_por: number | null;
  cancelado_por_nombre: string | null;
}

/** Fila de `GET .../` (EC-981). */
export type RfidReconciliationRow = RfidReconciliationBase & RfidReconciliationTotals;

/** `GET .../{id}/?sin_lecturas=1`: cabecera y resumen, sin las lecturas. */
export interface RfidReconciliationDetail extends RfidReconciliationBase {
  resumen: RfidReconciliationSummary;
}

/** `GET .../{id}/` y la respuesta del alta: también las lecturas. */
export interface RfidReconciliation extends RfidReconciliationDetail {
  lecturas: RfidReconciliationRead[];
}

/** Cuerpo de `POST .../`: `orden_compra` u `op`, nunca los dos. */
export interface CreateRfidReconciliationPayload {
  tipo_origen: RfidReconciliationTipoOrigen;
  orden_compra?: number;
  op?: number;
  almacen: number;
  serie_codigo?: string;
  remision?: string;
  factura_referencia?: string;
  observaciones?: string;
}
