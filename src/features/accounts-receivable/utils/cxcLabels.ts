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

type VencimientoFields = Pick<CuentaPorCobrarRow, "esta_vencida" | "dias_vencido" | "estatus" | "saldo">;

/** Estado del vencimiento: lo que pinta la celda y lo que filtra su encabezado. */
export type VencimientoEstado = "vencida" | "al_corriente" | "cerrada";

/**
 * `vencida` según `esta_vencida` (la regla única de KPIs, alerta y antigüedad),
 * `al_corriente` si aún tiene saldo por cobrar y `cerrada` para una cuenta
 * Pagada o Cancelada (o sin saldo), que ya no está ni vencida ni al corriente.
 */
export const getVencimientoEstado = (cuenta: VencimientoFields): VencimientoEstado => {
  if (cuenta.esta_vencida) return "vencida";
  return tieneSaldoPorCobrar(cuenta) ? "al_corriente" : "cerrada";
};

/** Opciones del filtro de encabezado de Vencimiento, en el orden del filtro. */
export const VENCIMIENTO_ESTADO_OPTIONS: { value: VencimientoEstado; label: string }[] = [
  { value: "vencida", label: "Vencida" },
  { value: "al_corriente", label: "Al corriente" },
  { value: "cerrada", label: "Cerrada" },
];

/**
 * Situación del vencimiento, debajo de la fecha (`getVencimientoEstado`): "N
 * días vencida", "Al corriente", o `""` para una cuenta cerrada, que no lleva
 * renglón.
 */
export const getVencimientoSituacion = (cuenta: VencimientoFields): string => {
  const estado = getVencimientoEstado(cuenta);
  if (estado === "vencida") {
    return `${cuenta.dias_vencido} ${cuenta.dias_vencido === 1 ? "día vencida" : "días vencida"}`;
  }
  return estado === "al_corriente" ? "Al corriente" : "";
};
