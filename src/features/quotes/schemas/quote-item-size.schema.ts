/**
 * Schema para la talla de un item de cotización (talla + cantidad).
 */
import { z } from "zod";

export const quoteItemSizeSchema = z.object({
  tallaId: z.coerce.number().int().min(1, "Requerido"),
  nombre: z.string().min(1, "Requerido"),
  cantidad: z
    .coerce.number({
      message: "Debe ser un número válido",
    })
    .int("Debe ser un número entero")
    .min(1, "Debe ser mayor o igual a 1"),
  /**
   * Precio con que se CARGÓ la talla en la edición (`precio_unitario` de la
   * talla en la respuesta; `null` si no traía). Solo de formulario: el
   * formulario no lo captura, lo devuelve mientras el precio del renglón siga
   * siendo el cargado (`resolveQuoteFormLinePricing`, EC-1128). Ausente en las
   * tallas nuevas y en el alta. Sin restricciones a propósito: no hay input
   * donde corregirlo, así que nunca debe bloquear el envío.
   */
  loadedPrice: z.number().nullish(),
});