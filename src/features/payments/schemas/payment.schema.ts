import { z } from "zod";
import { MONEY_REGEX, toCents } from "@/src/features/accounts-receivable/schemas/register-pending-invoice.schema";
import { METODO_PAGO_VALUES } from "../constants/paymentStatus";

/**
 * Esquema del formulario de alta de pagos a proveedor.
 *
 * Valida los VALORES DEL FORMULARIO, no el payload: cada línea arrastra datos de
 * la CxP elegida (`saldo`, `moneda_codigo`, el folio) que NO viajan al API pero
 * que la vista necesita para pintar el renglón y que el `superRefine` necesita
 * para validar el techo. El mapeo al cuerpo del API vive en
 * `utils/buildPagoPayload.ts`.
 *
 * `MONEY_REGEX`/`toCents` se reutilizan de CxC en vez de reescribirse: son la
 * fuente de verdad del proyecto para dinero de 2 decimales y comparación en
 * centavos enteros.
 *
 * Reglas espejo de las que aplica el backend, para evitar el 400 de ida y vuelta
 * (el 400 sigue siendo la autoridad):
 *  - al menos una línea;
 *  - `importe_aplicado` > 0 y con formato de dinero;
 *  - `importe_aplicado` <= `saldo` de su CxP.
 *
 * NO se valida aquí el cuadre `sum(importe_aplicado) == total_pagado`: en esta
 * UI `total_pagado` es DERIVADO de las líneas (ver `buildPagoPayload`), así que
 * la igualdad se cumple por construcción y un refine sería tautológico. El
 * mensaje de cuadre del backend sí tiene dónde pintarse: llega en la llave
 * `total_pagado` y el formulario la trata como campo de cabecera.
 */

const MONEY_MESSAGE = "Importe inválido (usa hasta 2 decimales)";

/**
 * Línea del pago: una CxP y el importe que se le aplica.
 *
 * `cxp`, `saldo`, `moneda_id`, `moneda_codigo` y `factura_folio` los siembra el
 * Paso 1 del asistente y no se editan; viven en los valores del formulario solo
 * para pintar el renglón y validar el techo y la moneda.
 */
export const PagoLineFormSchema = z
  .object({
    /** FK a la CuentaPorPagar. Lo fija el selector, nunca el usuario. */
    cxp: z.number().int().positive(),
    /** Saldo de la CxP al momento de elegirla — el TECHO del importe. */
    saldo: z.string(),
    /**
     * Id de la moneda de la factura: el candado de moneda y la comparación con
     * la cuenta bancaria van por ID, como en el backend (nucleo-erp#1549).
     * `Moneda.codigo_iso` no es único (hay monedas globales y privadas con el
     * mismo código), así que comparar códigos daría por iguales dos monedas
     * que el backend distingue.
     */
    moneda_id: z.number().nullable(),
    /** Código ISO de la moneda de la factura, solo para mostrar y formatear. */
    moneda_codigo: z.string().nullable(),
    /** Folio de la factura (o `CxP #id` de respaldo), solo para mostrar. */
    factura_folio: z.string(),
    importe_aplicado: z
      .string()
      .min(1, "El importe es requerido")
      .regex(MONEY_REGEX, MONEY_MESSAGE)
      .refine((v) => Number(v) > 0, "El importe debe ser mayor a 0"),
    observaciones: z.string(),
  })
  .superRefine((line, ctx) => {
    // Techo por línea. Se omite si el importe no pasa el formato: en ese caso el
    // propio campo ya reporta su error y comparar contra el saldo produciría un
    // segundo mensaje confuso (mismo criterio que el cuadre de CxC).
    if (!MONEY_REGEX.test(line.importe_aplicado)) return;
    if (!MONEY_REGEX.test(line.saldo)) return;
    if (toCents(line.importe_aplicado) > toCents(line.saldo)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "El importe no puede exceder el saldo de la cuenta",
        path: ["importe_aplicado"],
      });
    }
  });

/**
 * Moneda (id) a la que quedó fijado el pago, derivada de sus líneas.
 *
 * Devuelve `undefined` cuando NO hay líneas (sin candado) y `number | null`
 * cuando ya hay al menos una. `null` es una factura sin moneda resuelta: no se
 * puede pagar desde ninguna cuenta (toda cuenta tiene moneda), así que el Paso 1
 * no la deja elegir.
 *
 * Definición ÚNICA del candado: la usan el Paso 1, el filtro de cuentas del
 * Paso 2 y el `superRefine` de abajo.
 */
export const monedaIdDelPago = (
  lines: Pick<PagoLineFormValues, "moneda_id">[],
): number | null | undefined => (lines.length === 0 ? undefined : lines[0].moneda_id);

export const PagoFormSchema = z
  .object({
    proveedor: z.number().int().positive("El proveedor es requerido"),
    cuenta_bancaria: z.number().int().positive("La cuenta bancaria es requerida"),
    /**
     * Moneda (id) de la cuenta elegida. No viaja al API: la fija el formulario
     * al elegir la cuenta, para validar que sea la de las facturas.
     */
    cuenta_moneda: z.number().nullable(),
    // `<input type="date">` entrega "" o "YYYY-MM-DD". Vacío es válido: el backend
    // aplica su default `timezone.localdate` cuando la llave se OMITE (ver
    // `buildPagoPayload` — nunca se manda `null`, el campo no es nullable).
    fecha_pago: z.string(),
    metodo_pago: z.enum(METODO_PAGO_VALUES),
    referencia: z.string().max(100, "La referencia no puede exceder 100 caracteres"),
    referencia_operacion: z
      .string()
      .max(100, "La referencia de operación no puede exceder 100 caracteres"),
    observaciones: z.string(),
    pago_detalles: z
      .array(PagoLineFormSchema)
      .min(1, "Agrega al menos una cuenta por pagar"),
  })
  .superRefine((data, ctx) => {
    // Reglas que MIRAN EL ARREGLO COMPLETO. Lo que el Paso 1 deja elegir (sin
    // repetidas, una sola moneda) es una comodidad de la interfaz, no una
    // validación: los invariantes se afirman aquí.

    // 1. Una CxP no puede aplicarse dos veces en el mismo pago: serían dos
    //    importes contra un mismo saldo, y el backend valida cada renglón por
    //    separado, así que podría aceptarlos.
    const vistos = new Set<number>();
    for (const line of data.pago_detalles) {
      if (vistos.has(line.cxp)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Hay cuentas por pagar repetidas en el pago",
          path: ["pago_detalles"],
        });
        break;
      }
      vistos.add(line.cxp);
    }

    // 2. Un pago sale de UNA cuenta bancaria, con una sola moneda, y aquí no se
    //    convierten divisas: mezclarlas haría de `total_pagado` una suma sin
    //    significado. Se compara por id (ver `moneda_id`).
    const moneda = monedaIdDelPago(data.pago_detalles);
    if (
      moneda !== undefined &&
      data.pago_detalles.some((line) => line.moneda_id !== moneda)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Todas las cuentas por pagar deben ser de la misma moneda",
        path: ["pago_detalles"],
      });
    }

    // 3. La cuenta bancaria debe estar en la moneda de las facturas: el backend
    //    lo exige al aplicar (`400 cuenta_bancaria`, nucleo-erp#1549). El Paso 2
    //    solo ofrece cuentas de esa moneda; esto cubre cualquier otra vía.
    if (
      moneda !== undefined &&
      data.cuenta_bancaria > 0 &&
      (moneda === null || data.cuenta_moneda !== moneda)
    ) {
      const codigo = data.pago_detalles[0]?.moneda_codigo;
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: codigo
          ? `La cuenta bancaria no está en ${codigo}, la moneda de las facturas: elige una cuenta en ${codigo}`
          : "La cuenta bancaria no está en la moneda de las facturas",
        path: ["cuenta_bancaria"],
      });
    }
  });

export type PagoLineFormValues = z.infer<typeof PagoLineFormSchema>;
export type PagoFormValues = z.infer<typeof PagoFormSchema>;

/**
 * Valores con que arranca el Paso 2: el proveedor y las líneas que eligió el
 * Paso 1; la cabecera en blanco.
 */
export const createPagoForm = (
  proveedor: number,
  pago_detalles: PagoLineFormValues[],
): PagoFormValues => ({
  proveedor,
  cuenta_bancaria: 0,
  cuenta_moneda: null,
  fecha_pago: "",
  metodo_pago: "Transferencia",
  referencia: "",
  referencia_operacion: "",
  observaciones: "",
  pago_detalles,
});
