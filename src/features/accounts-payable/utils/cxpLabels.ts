import { safeParseAmount } from "@/src/utils/formatCurrency";
import type {
  CuentaPorPagar,
  CuentaPorPagarRow,
} from "../interfaces/accounts-payable.interface";

/** Texto del proveedor: su nombre resuelto, o `Proveedor #N` si llega vacío. */
export const getProveedorLabel = (
  cuenta: Pick<CuentaPorPagar, "proveedor" | "proveedor_nombre">,
): string => cuenta.proveedor_nombre || `Proveedor #${cuenta.proveedor}`;

/**
 * Texto de la factura de proveedor: su folio, o `Factura #N` si no tiene
 * (`null` cuando la factura es de otra empresa, o un folio en blanco).
 */
export const getFacturaProveedorLabel = (
  cuenta: Pick<CuentaPorPagar, "factura_proveedor" | "factura_proveedor_folio">,
): string => cuenta.factura_proveedor_folio?.trim() || `Factura #${cuenta.factura_proveedor}`;

/**
 * ¿La factura se puede abrir? Solo un folio `null` indica una factura de otra
 * empresa (nucleo-erp#1518); un folio en blanco es una factura propia sin folio,
 * que sí se enlaza (como `Factura #N`).
 */
export const canOpenFacturaProveedor = (
  cuenta: Pick<CuentaPorPagar, "factura_proveedor" | "factura_proveedor_folio">,
): boolean => cuenta.factura_proveedor_folio !== null && cuenta.factura_proveedor != null;

/**
 * ¿La cuenta todavía representa dinero por pagar? Conserva saldo y no está
 * `Pagada` ni `Cancelada`: una CxP cancelada conserva su saldo, pero ya no se
 * paga (nucleo-erp#1521).
 */
export const tieneSaldoPorPagar = (cuenta: Pick<CuentaPorPagar, "estatus" | "saldo">): boolean =>
  cuenta.estatus !== "Pagada" &&
  cuenta.estatus !== "Cancelada" &&
  safeParseAmount(cuenta.saldo) > 0;

type VencimientoFields = Pick<CuentaPorPagarRow, "esta_vencida" | "dias_vencido" | "estatus" | "saldo">;

/** Estado del vencimiento: lo que pinta la celda y lo que filtra su encabezado. */
export type CxpVencimientoEstado = "vencida" | "al_corriente" | "cerrada";

/**
 * Vencida (la regla de `?vencidas=true`), al corriente (con saldo por pagar,
 * también sin fecha de vencimiento) o cerrada (pagada o cancelada). Mismo
 * reparto que el de CxC.
 */
export const getCxpVencimientoEstado = (cuenta: VencimientoFields): CxpVencimientoEstado => {
  if (cuenta.esta_vencida) return "vencida";
  return tieneSaldoPorPagar(cuenta) ? "al_corriente" : "cerrada";
};

/** Opciones del filtro de encabezado de Vencimiento, en el orden del filtro. */
export const CXP_VENCIMIENTO_ESTADO_OPTIONS: { value: CxpVencimientoEstado; label: string }[] = [
  { value: "vencida", label: "Vencida" },
  { value: "al_corriente", label: "Al corriente" },
  { value: "cerrada", label: "Cerrada" },
];

/**
 * La línea bajo la fecha de vencimiento: "N días vencida", "Al corriente" o
 * nada si la cuenta ya está cerrada.
 */
export const getCxpVencimientoSituacion = (cuenta: VencimientoFields): string => {
  const estado = getCxpVencimientoEstado(cuenta);
  if (estado === "vencida") {
    return `${cuenta.dias_vencido} ${cuenta.dias_vencido === 1 ? "día vencida" : "días vencida"}`;
  }
  return estado === "al_corriente" ? "Al corriente" : "";
};
