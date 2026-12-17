import { ACTIVO_INACTIVO_CFG, StatusBadge } from "./StatusBadge";

/**
 * Marca de un registro dado de baja (cliente, usuario) dentro de un selector o
 * un filtro: el mismo badge "Inactivo" de los catálogos (`ACTIVO_INACTIVO_CFG`).
 */
export function InactiveRecordBadge() {
  return <StatusBadge status="inactivo" config={ACTIVO_INACTIVO_CFG} />;
}
