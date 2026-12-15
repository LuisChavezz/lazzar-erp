// Contrato del endpoint para registrar manualmente una factura pendiente por
// cobrar (`POST /finanzas/facturas/registrar-pendiente-cobro/`). El backend crea
// la Factura y, en la misma operación, su Cuenta por Cobrar asociada.
//
// Las llaves conservan el nombre español del contrato del backend — no traducir.
// `empresa` y `sucursal` NO forman parte del cuerpo: el servidor los resuelve a
// partir del usuario autenticado.

export interface RegisterPendingInvoiceBody {
  cliente: number;
  moneda: number;
  /** FK opcional; `null` cuando no se vincula a un pedido. */
  pedido: number | null;
  /** Opcional; si se omite/vacío, el backend lo autogenera. */
  folio?: string;
  /** Opcional, ISO `YYYY-MM-DD`. */
  fecha_vencimiento?: string;
  subtotal: string;
  descuento: string;
  impuestos: string;
  total: string;
  /**
   * MXN por unidad de `moneda` (hasta 6 decimales, > 0). Obligatorio fuera de
   * MXN (sin él: `400 {"tipo_cambio": [...]}`); en MXN se OMITE, porque el
   * backend lo valida aunque después lo descarte.
   */
  tipo_cambio?: string;
  referencia?: string;
  observaciones?: string;
}

/** Factura devuelta en la respuesta 201. */
export interface RegisterPendingInvoiceFactura {
  id: number;
  folio: string;
  estatus: string;
  cliente: number;
  moneda: number;
  pedido: number | null;
  subtotal: string;
  descuento: string;
  impuestos: string;
  total: string;
  fecha_vencimiento: string | null;
  /** Lo capturado ("18.250000"), o `null` en MXN. No puede corregirse después. */
  tipo_cambio: string | null;
}

/** Cuenta por Cobrar creada junto con la factura. */
export interface RegisterPendingInvoiceCuentaPorCobrar {
  id: number;
  estatus: string;
  saldo: string;
  referencia: string;
  fecha_vencimiento: string | null;
}

/** Póliza generada junto con la factura (nucleo-erp#1885). */
export interface RegisterPendingInvoicePoliza {
  id: number;
  folio: string | null;
  tipo: string;
  estatus: string;
  /** Número de líneas de la póliza. */
  detalles: number;
}

/**
 * Respuesta 201 completa del endpoint, también la de un reenvío con la misma
 * `Idempotency-Key` (EC-1110), que trae el estado ACTUAL: la factura puede
 * venir ya cancelada.
 */
export interface RegisterPendingInvoiceResponse {
  factura: RegisterPendingInvoiceFactura;
  /**
   * `null` solo si la fila de la CxC ya no existe cuando llega un reenvío (en el
   * alta siempre viene). Hoy ningún lector la usa.
   */
  cuenta_por_cobrar: RegisterPendingInvoiceCuentaPorCobrar | null;
  /**
   * `null` cuando la empresa no contabiliza (en el alta y en el reenvío).
   * Opcional: un backend anterior a nucleo-erp#1885 no la manda.
   */
  poliza?: RegisterPendingInvoicePoliza | null;
}
