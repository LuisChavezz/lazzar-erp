/**
 * IVA y gran total EN VIVO del formulario de edición del pedido en Mesa de
 * Control. Función pura.
 *
 * Desde nucleo-erp#1915 (#1832) el servidor recalcula `subtotal` y
 * `gran_total` del pedido en cada guardado (`_recalcular_totales`) e ignora los
 * que mande el cliente: esto es solo la vista previa, y tiene que dar lo mismo
 * que esa cuenta:
 *
 *   base = subtotal − descuento_global + servicios extra + flete + seguros
 *          + ieps + envio + programa_bordados + bordado_pantalones_extras
 *          + serigrafia + reflejante
 *   gran_total = base × (1 + iva/100), a centavos
 *
 * `ieps` entra en la base ANTES del IVA, igual que en la edición de cotización
 * (`useQuoteEditForm`, EC-1128). Se calcula con la misma expresión que ese
 * formulario (IVA a centavos y luego la suma): con montos en centavos y el IVA
 * fijo de 16 % no hay medio centavo exacto, así que coincide con el redondeo
 * único del servidor.
 */
export interface PedidoMesaControlCargos {
  flete: number;
  seguros: number;
  /** El IEPS guardado: el formulario no lo captura, se arrastra. */
  ieps: number;
  envio: number;
  programaBordados: number;
  bordadoPantalonesExtras: number;
  serigrafia: number;
  reflejante: number;
  /** Σ `monto × cantidad` de los servicios extra. */
  serviciosExtras: number;
}

export interface PedidoMesaControlTotals {
  ivaAmount: number;
  granTotal: number;
}

/**
 * @param baseSubtotal `subtotal − descuento_global` (`computeCarriedDiscountSubtotals`).
 * @param ivaPorcentaje Porcentaje ENTERO (16), no la fracción.
 */
export const computePedidoMesaControlTotals = (
  baseSubtotal: number,
  cargos: PedidoMesaControlCargos,
  ivaPorcentaje: number,
): PedidoMesaControlTotals => {
  const extras =
    cargos.flete +
    cargos.seguros +
    cargos.ieps +
    cargos.envio +
    cargos.programaBordados +
    cargos.bordadoPantalonesExtras +
    cargos.serigrafia +
    cargos.reflejante +
    cargos.serviciosExtras;
  const ivaAmount = Number(((baseSubtotal + extras) * (ivaPorcentaje / 100)).toFixed(2));
  const granTotal = Number((baseSubtotal + extras + ivaAmount).toFixed(2));
  return { ivaAmount, granTotal };
};
