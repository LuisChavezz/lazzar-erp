import {
  INVOICE_CFDI_STATE_CONFIG,
  getInvoiceCfdiState,
  type InvoiceCfdiState,
} from "@/src/features/invoicing/utils/invoiceCfdiState";
import type {
  CuentaPorCobrar,
  CuentaPorCobrarList,
  CuentaPorCobrarRow,
} from "../interfaces/accounts-receivable.interface";
import { tieneSaldoPorCobrar } from "./accounts-receivable.utils";

/** Texto del cliente: su nombre resuelto, o `Cliente #N` si llega vacío. */
export const getClienteLabel = (cuenta: Pick<CuentaPorCobrar, "cliente" | "cliente_nombre">): string =>
  cuenta.cliente_nombre || `Cliente #${cuenta.cliente}`;

/** Texto de la factura: su folio, o `Factura #N` si llega vacío. */
export const getFacturaLabel = (cuenta: Pick<CuentaPorCobrar, "factura_id" | "factura_folio">): string =>
  cuenta.factura_folio || `Factura #${cuenta.factura_id}`;

type CxcCfdiFields = Pick<
  CuentaPorCobrarList,
  | "factura_cfdi_uuid"
  | "factura_cfdi_pendiente"
  | "factura_cfdi_cancelado"
  | "factura_cfdi_cancelacion_solicitada"
>;

/**
 * Estado del CFDI de la factura de la CxC, con la MISMA regla que Facturación
 * (`getInvoiceCfdiState`), alimentada con los `factura_cfdi_*` del listado.
 *
 * `null` cuando el backend no informa el CFDI: con la factura de otra empresa
 * (datos legados) manda esos campos en `null`, y leerlos como "Sin timbrar"
 * afirmaría algo que no se sabe.
 */
export const getCxcCfdiState = (cuenta: CxcCfdiFields): InvoiceCfdiState | null => {
  if (cuenta.factura_cfdi_pendiente == null && cuenta.factura_cfdi_cancelado == null) return null;
  return getInvoiceCfdiState({
    cfdi_uuid: cuenta.factura_cfdi_uuid,
    cfdi_pendiente: cuenta.factura_cfdi_pendiente,
    cfdi_cancelado: cuenta.factura_cfdi_cancelado,
    cfdi_cancelacion_solicitada: cuenta.factura_cfdi_cancelacion_solicitada,
  });
};

/** Rótulo del estado del CFDI; `""` si no se informa. */
export const getCxcCfdiStateLabel = (cuenta: CxcCfdiFields): string => {
  const state = getCxcCfdiState(cuenta);
  return state === null ? "" : (INVOICE_CFDI_STATE_CONFIG[state].label ?? "");
};

/**
 * Situación del vencimiento, debajo de la fecha: "N días vencida" si está
 * vencida (`esta_vencida`, la regla única de KPIs, alerta y antigüedad), "Al
 * corriente" si aún tiene saldo por cobrar, y `""` para una cuenta Pagada o
 * Cancelada, que ya no está ni vencida ni al corriente.
 */
export const getVencimientoSituacion = (
  cuenta: Pick<CuentaPorCobrarRow, "esta_vencida" | "dias_vencido" | "estatus" | "saldo">,
): string => {
  if (cuenta.esta_vencida) {
    return `${cuenta.dias_vencido} ${cuenta.dias_vencido === 1 ? "día vencida" : "días vencida"}`;
  }
  return tieneSaldoPorCobrar(cuenta) ? "Al corriente" : "";
};
