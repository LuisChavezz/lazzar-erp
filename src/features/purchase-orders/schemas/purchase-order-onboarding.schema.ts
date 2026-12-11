import { z } from "zod";
import { getLocalTodayDate } from "@/src/utils/formatDate";
import { createFechaVencimientoSchema } from "./purchase-order-fecha-vencimiento.schema";
import {
  pedidosSchema,
  purchaseOrderTipoCambioError,
  referenciaSchema,
  sendablePurchaseOrderTipoCambio,
  tipoCambioSchema,
  tipoCompraSchema,
  type MonedaCodigoResolver,
} from "./purchase-order-header-fields.schema";

/**
 * Encabezado del alta (`POST /compras/ordenes/onboarding/`, anidado bajo
 * `orden_compra`). `fecha_oc` ya no se captura: el servidor la fija con la
 * fecha del día al crear la orden (es la "fecha de generación") y descarta
 * cualquier valor que mande el cliente.
 *
 * Es una FACTORÍA porque `tipo_cambio` depende del CÓDIGO de la moneda y el
 * formulario solo guarda su id (`resolveMonedaCodigo`, con el catálogo del
 * onboarding): obligatorio fuera de MXN y, en MXN, fuera del body.
 */
export const createPurchaseOrderEncabezadosSchema = (resolveMonedaCodigo: MonedaCodigoResolver) =>
  z.object({
    orden_compra: z
      .object({
        sucursal: z
          .number({ message: "La sucursal es requerida" })
          .min(1, "La sucursal es requerida"),
        // Almacén destino de la recepción (EC-796): obligatorio en el alta por
        // decisión de negocio, aunque el backend lo acepte opcional.
        almacen: z
          .number({ message: "El almacén destino es requerido" })
          .min(1, "El almacén destino es requerido"),
        proveedor: z
          .number({ message: "El proveedor es requerido" })
          .min(1, "El proveedor es requerido"),
        moneda: z
          .number({ message: "La moneda es requerida" })
          .min(1, "La moneda es requerida"),
        // Piso: hoy según la fecha LOCAL del navegador. OJO: el backend fija
        // `fecha_oc` con el día en UTC (`timezone.now().date()`, bug conocido), así
        // que una orden creada entre las 18:00 y las 24:00 de México nace con
        // `fecha_oc` = mañana y un vencimiento "hoy" queda un día antes de su
        // generación. La edición no bloquea ese caso (la regla no se aplica a la
        // fecha ya guardada); la corrección de fondo va en el backend.
        fecha_vencimiento: createFechaVencimientoSchema(
          () => getLocalTodayDate(),
          "La fecha de vencimiento no puede ser anterior a hoy",
        ),
        referencia: referenciaSchema,
        observaciones: z.string().default(""),
        tipo_compra: tipoCompraSchema,
        pedidos: pedidosSchema,
        // Pesos por unidad de `moneda` (#809): el texto del `MoneyInput`.
        tipo_cambio: tipoCambioSchema,
      })
      .superRefine((data, ctx) => {
        const message = purchaseOrderTipoCambioError(data.tipo_cambio, resolveMonedaCodigo(data.moneda));
        if (message) ctx.addIssue({ code: "custom", message, path: ["tipo_cambio"] });
      })
      // Fuera de MXN viaja normalizado; en MXN no viaja (el backend lo
      // guardaría como `null` sin decir nada).
      .transform(({ tipo_cambio, ...rest }): typeof rest & { tipo_cambio?: string } => {
        const sendable = sendablePurchaseOrderTipoCambio(tipo_cambio, resolveMonedaCodigo(rest.moneda));
        return sendable === undefined ? rest : { ...rest, tipo_cambio: sendable };
      }),
  });

/**
 * Valores del formulario (entrada del schema): `fecha_vencimiento` es el texto
 * crudo del `<input type="date">` (`""` = sin fecha) y `tipo_cambio` el del
 * `MoneyInput` (`""` = sin capturar). La salida validada es
 * `PurchaseOrderEncabezados`, con `null` en lugar de la fecha vacía.
 */
export type PurchaseOrderEncabezadosFormValues = z.input<
  ReturnType<typeof createPurchaseOrderEncabezadosSchema>
>;

/**
 * Valida el precio unitario editable de un renglón de producto (Step 2 de
 * alta y edición). El precio viaja como string numérico (mismo formato que
 * `PurchaseOrderDetalleItem.precio`). Es obligatorio: un renglón nuevo arranca
 * vacío (EC-1091) y vacío se pide capturarlo.
 */
export const PurchaseOrderDetallePrecioSchema = z
  .string()
  .refine((v) => v.trim() !== "", { message: "Captura el precio unitario", abort: true })
  .refine((v) => !Number.isNaN(parseFloat(v)) && parseFloat(v) > 0, {
    message: "El precio debe ser mayor a 0",
  });
