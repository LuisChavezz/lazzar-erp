import { z } from "zod";
import {
  MONEY_REGEX,
  toCents,
} from "@/src/features/accounts-receivable/schemas/register-pending-invoice.schema";
import { centsToMoney, sumMoneyCents } from "@/src/utils/moneyCents";
import { normalizeCapturedDecimal } from "@/src/utils/decimal";

/**
 * Esquema del formulario de alta de notas de crédito.
 *
 * Valida los VALORES DEL FORMULARIO, no el payload: la cabecera arrastra datos
 * de la cuenta por cobrar elegida (`factura_folio`, `moneda_codigo`,
 * `cxc_saldo`) y cada línea arrastra los del concepto de la factura
 * (`producto_nombre`) que NO viajan al API pero que la vista necesita para
 * pintar y que el `superRefine` necesita para validar el techo. El mapeo al
 * cuerpo del API vive en `utils/buildNotaCreditoPayload.ts`.
 *
 * `MONEY_REGEX`/`toCents` se reutilizan de CxC en vez de reescribirse: son la
 * fuente de verdad del proyecto para dinero de 2 decimales y comparación en
 * centavos enteros.
 *
 * ─── LO QUE ESTE ESQUEMA **NO** VALIDA, A PROPÓSITO ────────────────────────
 *
 * 1. **`total` NO se deriva de las líneas, y no se exige que las líneas sumen
 *    `total`.** Es la diferencia estructural con el pago, donde `total_pagado`
 *    era una suma y el cuadre se cumplía por construcción. Aquí el backend
 *    aplica `nota.total` a la cuenta por cobrar SIN mirar las líneas
 *    (`NotaCreditoService.aplicar_nota_credito` solo lee `nota.total`), así que
 *    las líneas son documentales: describen QUÉ se acredita, no CUÁNTO. Forzar
 *    la igualdad inventaría una regla que el documento no tiene e impediría el
 *    caso legítimo de acreditar un monto global sin desglosarlo concepto a
 *    concepto.
 *
 * 2. **No se exige al menos una línea.** Por lo mismo: una nota sin desglose es
 *    un documento válido para el backend y para la operación.
 *
 * 3. **`subtotal` e `impuestos` no se derivan de nada.** Ni del total ni de
 *    las líneas: una factura puede tener varias tasas y una nota puede acreditar
 *    una parte. Se capturan, y el `total` es su suma (ver abajo).
 *
 * ─── EL TOTAL ES LA SUMA ──────────────────────────────────────────────────
 *
 * El backend exige `|subtotal + impuestos − total| ≤ 0.01` en el alta, al
 * editar importes o estatus y en `timbrar/` (nucleo-erp#1549). Por eso el total
 * NO se captura: es `subtotal + impuestos`, en centavos (`notaCreditoTotalCents`),
 * y es lo que viaja en el POST (`buildNotaCreditoPayload`). Así nunca discrepan.
 *
 * ─── LO QUE SÍ VALIDA ─────────────────────────────────────────────────────
 *
 * Solo reglas que el backend también aplica (para ahorrar el 400 de ida y
 * vuelta; el 400 sigue siendo la autoridad) o que evitan un documento sin
 * sentido:
 *  - factura y cliente elegidos;
 *  - subtotal e impuestos capturados, con formato de dinero;
 *  - AL EMITIR: total (la suma) `> 0` y `<= saldo` de la CxC;
 *  - una misma línea de factura no se acredita dos veces.
 */

const MONEY_MESSAGE = "Importe inválido (usa hasta 2 decimales)";

/**
 * Motivo único de la regla "una nota en cero no se emite".
 *
 * Vive aquí —y no en cada punto de emisión— porque la regla se aplica en DOS
 * caminos que llegan al mismo efecto: el alta con `estatus: "Emitida"` (que la
 * valida en el `superRefine` de abajo) y la emisión de un borrador ya guardado
 * desde el listado, que no pasa por este esquema. El mensaje que ve el usuario
 * debe ser el mismo en ambos.
 */
export const TOTAL_CERO_MESSAGE = "El total debe ser mayor a 0 para emitir la nota";

/**
 * `true` si `total` es un importe con formato válido y mayor a 0 — la condición
 * que debe cumplirse para que emitir la nota acredite algo de verdad.
 *
 * Emitir una nota en cero es un no-op silencioso: el backend marca el documento
 * `Emitida` pero `aplicar_nota_credito` retorna sin tocar la cuenta por cobrar
 * cuando `total <= 0`, y responde 200. Quedaría una nota "emitida" que no
 * acreditó nada — justo la clase de éxito engañoso que el propio backend acaba
 * de eliminar para el caso de la factura sin CxC.
 *
 * Un `total` mal formado devuelve `false` pero NO es asunto de esta regla: en el
 * formulario ya lo reporta el campo con `MONEY_MESSAGE`, y una nota ya guardada
 * siempre trae un decimal válido del backend.
 */
export const totalEsAcreditable = (total: string): boolean =>
  MONEY_REGEX.test(total) && toCents(total) > 0;

/** Campo de dinero de captura: string con formato válido. Puede ser "0.00". */
const money = z
  .string()
  .min(1, "El importe es requerido")
  .regex(MONEY_REGEX, MONEY_MESSAGE);

/**
 * Total de la nota en CENTAVOS enteros: `subtotal + impuestos`. `null` mientras
 * alguno falte o no tenga formato de dinero (su campo ya avisa). Definición
 * ÚNICA: la usan el total que se ve, el esquema y el payload.
 *
 * La captura a medias se normaliza ("100." cuenta como 100, ".5" como 0.5),
 * como `sumImportesEnCentavos`, para que el total no desaparezca mientras se
 * teclea. El esquema sigue rechazando esa captura al enviar, así que el payload
 * solo ve valores completos.
 */
export const notaCreditoTotalCents = (values: {
  subtotal: string;
  impuestos: string;
}): number | null =>
  sumMoneyCents([
    normalizeCapturedDecimal(values.subtotal),
    normalizeCapturedDecimal(values.impuestos),
  ]);

/** El total como decimal de la API ("116.00"), o `null` (ver `notaCreditoTotalCents`). */
export const notaCreditoTotal = (values: { subtotal: string; impuestos: string }): string | null => {
  const cents = notaCreditoTotalCents(values);
  return cents === null ? null : centsToMoney(cents);
};

/**
 * Línea de la nota: un concepto de la factura y los importes que se le
 * acreditan.
 *
 * `factura_detalle` y `producto_nombre` los siembra el selector y no se editan;
 * `producto_nombre` vive en los valores del formulario solo para pintar el
 * renglón (el API no lo recibe ni lo devuelve en la línea de la nota, que solo
 * expone el id del `factura_detalle`).
 *
 * Los cuatro importes SÍ son editables: acreditar parcialmente un concepto es el
 * caso normal de una nota de crédito.
 */
export const NotaCreditoLineFormSchema = z.object({
  /** FK al `FacturaDetalle`. Lo fija el selector, nunca el usuario. */
  factura_detalle: z.number().int().positive("Selecciona un concepto de la factura"),
  /** Nombre del producto del concepto, solo para mostrar. */
  producto_nombre: z.string(),
  /** Cantidad e importe originales del concepto en la factura, solo para mostrar. */
  cantidad_facturada: z.string(),
  total_facturado: z.string(),
  cantidad: money,
  precio_unitario: money,
  impuesto: money,
  subtotal: money,
  total: money,
});

export const NotaCreditoFormSchema = z
  .object({
    /** FK a la factura. `0` = ninguna elegida. */
    factura: z.number().int().positive("Selecciona la factura a acreditar"),
    /**
     * FK al cliente. NO lo elige el usuario: se deriva de la factura elegida. El
     * backend valida que coincida con `factura.cliente`, así que derivarlo es la
     * única forma de que nunca discrepe.
     */
    cliente: z.number().int().positive("Selecciona la factura a acreditar"),
    /** Folio de la factura, solo para mostrar. */
    factura_folio: z.string(),
    /** Código ISO de la moneda de la factura, para formatear importes. */
    moneda_codigo: z.string().nullable(),
    /**
     * Saldo de la cuenta por cobrar de la factura al momento de elegirla — el
     * TECHO de `total` cuando la nota se emite.
     */
    cxc_saldo: z.string(),
    folio: z.string().max(30, "El folio no puede exceder 30 caracteres"),
    motivo: z.string().max(255, "El motivo no puede exceder 255 caracteres"),
    /** Requeridos: el total es su suma (ver `notaCreditoTotalCents`). */
    subtotal: z.string().min(1, "Captura el subtotal").regex(MONEY_REGEX, MONEY_MESSAGE),
    impuestos: z
      .string()
      .min(1, "Captura los impuestos (0 si no lleva)")
      .regex(MONEY_REGEX, MONEY_MESSAGE),
    /**
     * Qué se va a hacer al enviar. `Borrador` guarda el documento sin tocar la
     * cuenta por cobrar; `Emitida` aplica el crédito en el mismo POST. Vive en
     * los valores del formulario (y no como un argumento del submit) porque el
     * `superRefine` de abajo aplica reglas DISTINTAS según cuál sea: a un
     * borrador no se le exige todavía cuadrar con el saldo.
     */
    estatus: z.enum(["Borrador", "Emitida"]),
    observaciones: z.string(),
    nota_credito_detalles: z.array(NotaCreditoLineFormSchema),
  })
  .superRefine((data, ctx) => {
    // 1. Un mismo concepto de la factura no puede acreditarse dos veces: serían
    //    dos importes contra el mismo renglón. El filtrado del selector
    //    (`alreadySelectedIds`) es una comodidad de la interfaz, no una
    //    validación —`addLines` puede sembrar líneas sin pasar por él—, así que
    //    el invariante se afirma aquí. El backend NO lo impide.
    const vistos = new Set<number>();
    for (const line of data.nota_credito_detalles) {
      if (vistos.has(line.factura_detalle)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Hay conceptos repetidos en la nota",
          path: ["nota_credito_detalles"],
        });
        break;
      }
      vistos.add(line.factura_detalle);
    }

    // 2. Reglas que SOLO aplican al EMITIR. Un borrador es un documento en
    //    preparación: bloquearlo por un techo que el backend tampoco revisa
    //    mientras esté en `Borrador` impediría guardar el trabajo a medias.
    if (data.estatus !== "Emitida") return;

    const total = notaCreditoTotal(data);
    if (total === null) return;

    // 2a. Nada que acreditar (ver `totalEsAcreditable`). Misma condición y mismo
    //     mensaje que usa el listado al emitir un borrador ya guardado.
    if (!totalEsAcreditable(total)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: TOTAL_CERO_MESSAGE,
        path: ["total"],
      });
      return;
    }

    // 2b. Techo: el crédito no puede superar el saldo de la cuenta por cobrar.
    //     Es la misma regla que aplica el backend
    //     (`total_nc > saldo + 0.0001` → 400 en la llave `total`); aquí se
    //     adelanta para evitar el viaje. Si el saldo no tiene formato de dinero
    //     se omite la comparación en vez de inventar un techo.
    if (!MONEY_REGEX.test(data.cxc_saldo)) return;
    if (toCents(total) > toCents(data.cxc_saldo)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `El total no puede superar el saldo por cobrar de la factura (${data.cxc_saldo})`,
        path: ["total"],
      });
    }
  });

export type NotaCreditoLineFormValues = z.infer<typeof NotaCreditoLineFormSchema>;
export type NotaCreditoFormValues = z.infer<typeof NotaCreditoFormSchema>;

/** La cuenta por cobrar elegida en el Paso 1: lo que la nota toma de ella. */
export interface NotaCreditoFacturaSeed {
  factura_id: number;
  cliente: number;
  factura_folio: string | null;
  moneda_codigo: string | null;
  saldo: string;
}

/**
 * Valores iniciales del Paso 2, sembrados con la factura del Paso 1 y sin
 * líneas (las siembra su selector). `subtotal` e `impuestos` arrancan vacíos:
 * se capturan. `estatus` arranca en `Borrador`, el mismo default del modelo, y
 * los botones del pie lo fijan antes de enviar.
 */
export const createNotaCreditoForm = (cuenta: NotaCreditoFacturaSeed): NotaCreditoFormValues => ({
  factura: cuenta.factura_id,
  cliente: cuenta.cliente,
  factura_folio: cuenta.factura_folio ?? "",
  moneda_codigo: cuenta.moneda_codigo,
  cxc_saldo: cuenta.saldo,
  folio: "",
  motivo: "",
  subtotal: "",
  impuestos: "",
  estatus: "Borrador",
  observaciones: "",
  nota_credito_detalles: [],
});

/**
 * Suma de los `total` de las líneas, en CENTAVOS enteros.
 *
 * SOLO PARA MOSTRAR. A diferencia de `sumImportesEnCentavos` en pagos —que era
 * la definición única de `total_pagado`—, esta suma NO alimenta ningún campo del
 * payload: existe para que la vista pueda enseñar, junto al total de la nota,
 * cuánto suman los conceptos desglosados y el usuario note por su cuenta si
 * quiso que coincidieran. Las líneas con importe malformado se ignoran (su
 * propio campo ya reporta el error).
 */
export const sumTotalesDeLineasEnCentavos = (
  lines: NotaCreditoLineFormValues[],
): number =>
  lines.reduce(
    (total, line) =>
      MONEY_REGEX.test(line.total) ? total + toCents(line.total) : total,
    0,
  );

/** Centavos enteros → string decimal de 2 posiciones ("116000" → "1160.00"). */
export const centavosAMoneda = (cents: number): string => (cents / 100).toFixed(2);
