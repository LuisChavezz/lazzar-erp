import type { FacturaProveedor } from "../interfaces/factura-proveedor.interface";

/**
 * Facturas que el Paso 1 del alta manual de CxP ofrece: `Registrada` y SIN
 * ninguna cuenta por pagar. El backend rechaza una segunda CxP para la misma
 * factura aunque la primera esté cancelada (`uq_cxp_factura_proveedor`), así
 * que se cruzan contra TODAS las CxP del proveedor, de cualquier estatus.
 * `facturas-proveedor/` no ofrece ese filtro: el cruce es del cliente.
 */
export const facturasSinCuentaPorPagar = (
  facturas: readonly FacturaProveedor[],
  cuentas: readonly { factura_proveedor: number }[],
): FacturaProveedor[] => {
  const conCuenta = new Set(cuentas.map((cuenta) => cuenta.factura_proveedor));
  return facturas.filter(
    (factura) => factura.estatus === "Registrada" && !conCuenta.has(factura.id),
  );
};
