import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import { parseLineItemsDrfError, type ParsedLineItemsError } from "@/src/utils/parseLineItemsDrfError";
import { firstDocumentIdInMessage, rewriteParsedDocumentIds } from "@/src/utils/documentIdMessages";
import { createPago } from "../services/actions";
import type { CreatePagoPayload } from "../interfaces/payment.interface";
import { refreshPagoEffects } from "./refreshPagoLists";

/** Campos de cabecera que el backend puede señalar en un `400`. */
export type PagoHeaderErrorField =
  | "proveedor"
  | "cuenta_bancaria"
  | "fecha_pago"
  | "metodo_pago"
  | "referencia"
  | "referencia_operacion"
  | "observaciones"
  // El cuadre `|suma − total_pagado| <= 0.01` lo reporta el backend en ESTA
  // llave, no en `pago_detalles`: es un error de CABECERA aunque su causa esté
  // repartida entre las líneas.
  | "total_pagado";

/**
 * Error de alta de pago normalizado (ver `ParsedLineItemsError`): banner de
 * "todo o nada", errores de cabecera (incluido el cuadre en `total_pagado`) y
 * errores por línea indexados por posición.
 */
export interface ParsedPagoError extends ParsedLineItemsError<PagoHeaderErrorField> {
  /**
   * El backend no respondió (`isActionOutcomeUnknown`): el pago pudo haberse
   * registrado. NO se puede afirmar que no se guardó nada.
   */
  unconfirmed?: boolean;
}

/** Aviso de un alta sin respuesta: repetirla podría registrar el pago dos veces. */
export const PAGO_CREATE_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: el pago pudo haberse registrado. Cierra este formulario y revisa la lista de pagos y el saldo de las cuentas por pagar antes de volver a intentarlo.";

const HEADER_FIELDS: PagoHeaderErrorField[] = [
  "proveedor",
  "cuenta_bancaria",
  "fecha_pago",
  "metodo_pago",
  "referencia",
  "referencia_operacion",
  "observaciones",
  "total_pagado",
];

/** Llaves del cuerpo que no son de ningún campo y van al banner. */
const FORM_LEVEL_KEYS = [
  "detail",
  "non_field_errors",
  // EC-874: las facturas de las líneas son de varias sucursales.
  "sucursal",
] as const;

/** Una línea ENVIADA: su CxP y el folio de su factura, para nombrarla. */
export interface SentPagoLine {
  cxp: number;
  factura_folio: string;
}

/**
 * Normaliza el error de `POST /finanzas/pagos/` con el parser compartido de
 * documentos con líneas. Lo propio de pagos:
 *  - `pago_detalles` hecho solo de strings son errores de NEGOCIO ("La CxP 12
 *    aparece más de una vez en el pago.", "Importe 60 excede saldo 50 de la
 *    CxP 12."), no de la primera línea: hablan de UNA CxP por su id y se
 *    asignan a la línea con ese `cxp` (si no se encuentra, al banner).
 *  - `sucursal` (facturas de varias sucursales) va al banner.
 *  - los mensajes que nombran una CxP por id se reescriben con el folio de su
 *    factura (`rewriteParsedDocumentIds`), usando las líneas enviadas.
 *
 * `lines` son las líneas enviadas, en su orden. Sin ellas (pruebas) se reparte
 * igual pero sin asignar ni reescribir por id.
 */
export function parsePagoError(error: unknown, lines: readonly SentPagoLine[] = []): ParsedPagoError {
  if (isActionOutcomeUnknown(error)) {
    return {
      unconfirmed: true,
      formError: PAGO_CREATE_UNCONFIRMED_MESSAGE,
      fieldErrors: {},
      lineErrors: {},
      messages: [PAGO_CREATE_UNCONFIRMED_MESSAGE],
    };
  }
  const cxpIds = lines.map((line) => line.cxp);
  const parsed = parseLineItemsDrfError(error, {
    linesKey: "pago_detalles",
    headerFields: HEADER_FIELDS,
    formLevelKeys: FORM_LEVEL_KEYS,
    genericMessage: "Error al registrar el pago.",
    validationMessage: "Error de validación al registrar el pago.",
    wholeArrayStringsAreUnindexed: true,
    resolveUnindexedLine: (message) => {
      const id = firstDocumentIdInMessage(message, "CxP");
      return id === null ? -1 : cxpIds.indexOf(id);
    },
  });
  return rewriteParsedDocumentIds(
    parsed,
    "CxP",
    new Map(lines.map((line) => [line.cxp, line.factura_folio])),
  );
}

/** Lo que recibe la mutación: el cuerpo y las líneas para nombrar sus errores. */
export interface CreatePagoVariables {
  payload: CreatePagoPayload;
  lines: readonly SentPagoLine[];
}

/** Llave del alta: con ella en vuelo el asistente no se cierra (`StepWizardDialog`). */
export const createPagoMutationKey = ["create-pago"] as const;

/**
 * Mutación de alta de pago. `onServerError` recibe el error ya normalizado para
 * que el formulario lo reparta entre el banner de "todo o nada", los campos de
 * cabecera y las líneas.
 *
 * Relee todo lo que mueve un pago aplicado (`refreshPagoEffects`): el listado con
 * todos sus filtros, las CxP, la cuenta bancaria y las pólizas. La respuesta del
 * alta no se escribe en la lista: no trae la moneda ni los folios de factura.
 *
 * Si la petición se corta sin respuesta, el pago pudo registrarse: solo avisa.
 * La relectura la espera el formulario, que no deja reintentar hasta que salga
 * bien (`rereadPagoAfterLostResponse`, `useLostResponseCheck`).
 */
export const useCreatePago = (
  onServerError?: (parsed: ParsedPagoError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createPagoMutationKey,
    mutationFn: ({ payload }: CreatePagoVariables) => createPago(payload),
    onSuccess: () => {
      void refreshPagoEffects(queryClient);
      toast.success("Pago registrado correctamente");
    },
    onError: (error, { lines }) => {
      const parsed = parsePagoError(error, lines);
      onServerError?.(parsed);

      const toastMessage =
        parsed.messages.length > 0
          ? parsed.messages.join("\n")
          : parsed.formError ?? "Error al registrar el pago";
      toast.error(toastMessage);
    },
  });
};
