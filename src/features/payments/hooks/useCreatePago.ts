import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { pendingCreateCancelledMessage } from "@/src/utils/pendingCreateOutcome";
import { parseLineItemsDrfError, type ParsedLineItemsError } from "@/src/utils/parseLineItemsDrfError";
import { firstDocumentIdInMessage, rewriteParsedDocumentIds } from "@/src/utils/documentIdMessages";
import { createPago } from "../services/actions";
import type { Pago } from "../interfaces/payment.interface";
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
   * El backend no respondió (`isCreateOutcomeUnknown`): el pago pudo haberse
   * registrado. NO se puede afirmar que no se guardó nada.
   */
  unconfirmed?: boolean;
}

/** Aviso de un alta sin respuesta: repetirla podría registrar el pago dos veces. */
export const PAGO_CREATE_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: el pago pudo haberse registrado. Usa «Reintentar envío»: no lo registra dos veces.";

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
  // EC-1031: la `Idempotency-Key` no es válida o ya se usó con otros datos.
  "idempotency_key",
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
  if (isCreateOutcomeUnknown(error)) {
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

/**
 * Lo que recibe la mutación: el envío (clave y cuerpo ya serializado, de
 * `usePendingCreate`) y las líneas para nombrar sus errores.
 */
export interface CreatePagoVariables {
  submission: CreateSubmission;
  lines: readonly SentPagoLine[];
}

/** Texto del error de un alta, como lo muestra el toast. */
const pagoErrorText = (parsed: ParsedPagoError) =>
  parsed.messages.length > 0 ? parsed.messages.join("\n") : parsed.formError ?? "Error al registrar el pago";

/**
 * Lo que sigue a un `201`, del alta o de su reenvío: releer todo lo que mueve un
 * pago y avisar. El reenvío trae el pago en su estado ACTUAL: si ya se canceló,
 * lo dice en vez de darlo por registrado.
 */
const announcePagoCreated = (queryClient: QueryClient, pago: Pago) => {
  void refreshPagoEffects(queryClient);
  if (pago.estatus === "Cancelado") toast(pendingCreateCancelledMessage("pago"), { icon: "ℹ️" });
  else toast.success("Pago registrado correctamente");
};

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
 * Si la petición se corta sin respuesta (o responde un 5xx), el pago pudo
 * registrarse: solo avisa. El envío queda pendiente en `usePagoPendingCreate`
 * hasta "Reintentar envío".
 */
export const useCreatePago = (
  onServerError?: (parsed: ParsedPagoError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createPagoMutationKey,
    mutationFn: ({ submission }: CreatePagoVariables) => createPago(submission),
    onSuccess: (pago) => announcePagoCreated(queryClient, pago),
    onError: (error, { lines }) => {
      const parsed = parsePagoError(error, lines);
      onServerError?.(parsed);
      toast.error(pagoErrorText(parsed));
    },
  });
};

/**
 * El alta de pago PENDIENTE (EC-1030, `usePendingCreate`): vive en `PaymentList`
 * y llega al asistente, así que cerrar y volver a abrir el diálogo no la borra.
 * "Reintentar envío" reenvía el mismo cuerpo con la misma clave. Al perderse una
 * respuesta y tras cada respuesta del reenvío se relee todo lo que mueve un pago;
 * si el pago quedó registrado, `onDone` cierra el diálogo.
 */
export const usePagoPendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<Pago, readonly SentPagoLine[]>({
    mutationKey: createPagoMutationKey,
    documento: "pago",
    send: createPago,
    refresh: () => void refreshPagoEffects(queryClient),
    onCreated: (pago) => announcePagoCreated(queryClient, pago),
    // Como el `onError` del alta: el toast con el error ya repartido.
    onFailed: (error, lines) => toast.error(pagoErrorText(parsePagoError(error, lines))),
    onDone,
  });
};

export type PagoPendingCreate = PendingCreate<Pago, readonly SentPagoLine[]>;
