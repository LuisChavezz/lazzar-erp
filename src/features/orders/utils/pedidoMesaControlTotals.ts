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
 *
 * Cada importe entra redondeado a centavos como lo manda el payload
 * (`Number(x).toFixed(2)`): los schemas del formulario no limitan decimales, y
 * el servidor calcula con lo que recibe. Sin esto, un flete de 10.005 o un
 * precio de 10.004 daban una vista previa y un recorte del descuento distintos
 * de lo que el servidor guarda (o rechaza).
 */
import type { QuoteItem } from "@/src/features/quotes/interfaces/quote.interface";
import { normalizeItem } from "@/src/features/quotes/utils/quoteFormErrorTree";

/** Un importe como lo manda el payload de editar-mesa-control: `Number(x).toFixed(2)`. */
export const toPayloadCents = (value: number): number => Number(value.toFixed(2));

/**
 * Las partidas con el precio que manda el payload (`toPayloadCents`) y su
 * `importe` recalculado con él (`normalizeItem`). Es lo que se pasa a
 * `computeCarriedDiscountSubtotals` en Mesa de Control (vista previa, aviso y
 * guardado), para que el bruto y el recorte del descuento salgan del mismo
 * precio que recibe el servidor. Mesa de Control no carga precios por talla,
 * así que el bruto de cada partida es `cantidad × precio`.
 */
export const withPayloadPrices = (items: readonly QuoteItem[]): QuoteItem[] =>
  items.map((item) => normalizeItem({ ...item, precio: toPayloadCents(Number(item.precio) || 0) }));

/**
 * La cantidad de un servicio extra como la manda el payload: al menos 1
 * (`ServicioExtraInputSerializer.cantidad` es `min_value=1, default=1`), así
 * que una vacía o en 0 viaja como 1. La vista previa usa la misma.
 */
export const toPayloadServiceQuantity = (cantidad: unknown): number =>
  Math.max(1, Number(cantidad ?? 1) || 0);

type ServicioExtraRow = { nombre?: string | null; monto?: unknown; cantidad?: unknown };

/**
 * ¿El payload descarta esta fila de servicios extra? Solo una AÑADIDA en esta
 * sesión (`index >= serviciosBase`; las guardadas no se pueden quitar, el
 * emparejamiento del backend es posicional) y completamente vacía: sin nombre,
 * con monto 0 y la cantidad con que nace (1). La vista previa la ignora con el
 * mismo predicado. Una sin nombre pero con datos no se descarta: bloquea el
 * guardado (`requiresServiceName`).
 */
export const isDroppedServiceRow = (
  service: ServicioExtraRow,
  index: number,
  serviciosBase: number,
): boolean =>
  index >= serviciosBase &&
  !(service.nombre ?? "").trim() &&
  toPayloadCents(Number(service.monto) || 0) === 0 &&
  toPayloadServiceQuantity(service.cantidad) === 1;

/** Fila que viaja en el payload sin nombre: el backend la rechaza, el formulario la bloquea antes. */
export const requiresServiceName = (
  service: ServicioExtraRow,
  index: number,
  serviciosBase: number,
): boolean =>
  !(service.nombre ?? "").trim() && !isDroppedServiceRow(service, index, serviciosBase);

export interface PedidoMesaControlServicioExtra {
  monto: number;
  cantidad: number;
}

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
  /** Los servicios extra: suman `monto × cantidad`, con el `monto` a centavos. */
  serviciosExtras: readonly PedidoMesaControlServicioExtra[];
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
  const serviciosExtras = cargos.serviciosExtras.reduce(
    (sum, servicio) => sum + toPayloadCents(servicio.monto) * servicio.cantidad,
    0,
  );
  const extras =
    toPayloadCents(cargos.flete) +
    toPayloadCents(cargos.seguros) +
    toPayloadCents(cargos.ieps) +
    toPayloadCents(cargos.envio) +
    toPayloadCents(cargos.programaBordados) +
    toPayloadCents(cargos.bordadoPantalonesExtras) +
    toPayloadCents(cargos.serigrafia) +
    toPayloadCents(cargos.reflejante) +
    serviciosExtras;
  const ivaAmount = Number(((baseSubtotal + extras) * (ivaPorcentaje / 100)).toFixed(2));
  const granTotal = Number((baseSubtotal + extras + ivaAmount).toFixed(2));
  return { ivaAmount, granTotal };
};
