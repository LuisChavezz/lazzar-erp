import { z } from "zod";
import { normalizeCapturedDecimal } from "@/src/utils/decimal";
import {
  getTipoCambioError,
  PURCHASE_ORDER_TIPO_CAMBIO_INTEGER_DIGITS,
} from "@/src/utils/tipoCambio";
import { purchaseOrderRequiresTipoCambio } from "../utils/purchaseOrderTipoCambio";
import {
  DEFAULT_TIPO_COMPRA,
  TIPO_COMPRA_VALUES,
} from "../constants/purchaseOrderTipoCompra";

/**
 * Campos del encabezado de la orden que comparten el alta (anidado bajo
 * `orden_compra`) y la edición (plano). Viven aparte para que ambos schemas
 * apliquen exactamente las mismas reglas que el backend.
 */

/** Tope del backend (`OrdenCompra.referencia`, `max_length=50`). */
export const REFERENCIA_MAX_LENGTH = 50;

/**
 * Opcional: vacía viaja como `""` y el backend la guarda como `null`. Solo se
 * limita el largo, para que el error salga bajo el campo y no como un 400.
 */
export const referenciaSchema = z
  .string()
  .max(
    REFERENCIA_MAX_LENGTH,
    `La referencia no puede tener más de ${REFERENCIA_MAX_LENGTH} caracteres`,
  )
  .default("");

export const tipoCompraSchema = z
  .enum(TIPO_COMPRA_VALUES, { message: "Selecciona un tipo de compra válido" })
  .default(DEFAULT_TIPO_COMPRA);

/**
 * Pedidos de venta ligados (`[]` = ninguno). Reemplaza la lista completa en el
 * backend; el campo legado `pedido` no se usa.
 */
export const pedidosSchema = z.array(z.number().int().positive()).default([]);

/**
 * Código ISO de la moneda con ese id (`null` si no se conoce). Los schemas del
 * encabezado solo tienen el id de la moneda y el tipo de cambio depende de su
 * código: lo resuelve quien arma el formulario, con su catálogo.
 */
export type MonedaCodigoResolver = (monedaId: number) => string | null;

/**
 * Tipo de cambio capturado (pesos por unidad de la moneda de la orden), como
 * texto del `MoneyInput`. Solo cuenta fuera de MXN; ver
 * {@link purchaseOrderTipoCambioError} y {@link sendablePurchaseOrderTipoCambio}.
 */
export const tipoCambioSchema = z.string().default("");

/**
 * Error del tipo de cambio de una OC, o `null`: se exige solo si la moneda no
 * es MXN (#809 en el backend: sin él, 400), con el tope de
 * `OrdenCompra.tipo_cambio` (6 enteros, 6 decimales).
 */
export const purchaseOrderTipoCambioError = (
  tipoCambio: string,
  monedaCodigo: string | null,
): string | null =>
  purchaseOrderRequiresTipoCambio(monedaCodigo)
    ? getTipoCambioError(tipoCambio, monedaCodigo || "unidad", {
        maxIntegerDigits: PURCHASE_ORDER_TIPO_CAMBIO_INTEGER_DIGITS,
      })
    : null;

/**
 * Lo que viaja como `tipo_cambio`: el valor normalizado fuera de MXN y NADA en
 * MXN (`undefined`, que el encabezado omite). En MXN el backend lo guarda como
 * `null` aunque se mande, así que mandarlo sugeriría un control que no existe.
 */
export const sendablePurchaseOrderTipoCambio = (
  tipoCambio: string,
  monedaCodigo: string | null,
): string | undefined =>
  purchaseOrderRequiresTipoCambio(monedaCodigo) ? normalizeCapturedDecimal(tipoCambio) : undefined;
