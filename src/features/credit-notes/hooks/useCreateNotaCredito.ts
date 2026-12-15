import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError, AxiosHeaders } from "axios";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { readableTextBody } from "@/src/utils/requestFailureMessage";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { pendingCreateUnconfirmedMessage, type PendingRetryOutcome } from "@/src/utils/pendingCreateOutcome";
import { createNotaCredito } from "../services/actions";
import type {
  CreateNotaCreditoPayload,
  NotaCredito,
} from "../interfaces/credit-note.interface";
import {
  CREDIT_NOTE_CREATE_UNCONFIRMED_MESSAGE,
  CREDIT_NOTE_REJECTED_REPLAY_MESSAGE,
  CreditNoteCreateRejectedError,
  creditNoteCreateRevertedMessage,
  creditNoteRevertCause,
  creditNoteStampFailedMessage,
  creditNoteStampPendingMessage,
  describeEmittedNotaCredito,
  type EmittedNotaCreditoState,
  isUnconfirmedFailure,
  readStampFailedNota,
  STAMP_FAILED_TOAST_DURATION_MS,
  type StampFailedNota,
} from "../utils/creditNoteErrors";
import { invalidateCreditNoteQueries } from "./invalidateCreditNoteQueries";
import { fetchFreshNotaCredito } from "./fetchFreshNotaCredito";

/** Campos de cabecera que el backend puede señalar en un `400`. */
export type NotaCreditoHeaderErrorField =
  | "factura"
  | "cliente"
  | "folio"
  | "motivo"
  | "subtotal"
  | "impuestos"
  // El techo `total <= saldo de la CxC` lo reporta el backend en ESTA llave.
  | "total"
  | "estatus"
  | "observaciones";

/**
 * Error de alta de nota de crédito, normalizado desde el contrato del backend a
 * una forma que el formulario puede pintar de tres maneras:
 *  - `formError`   → banner del formulario (`cfdi` / detail / non_field_errors /
 *                    el error de parentesco de línea, que NO viene indexado).
 *  - `fieldErrors` → error bajo un campo de cabecera.
 *  - `lineErrors`  → error por línea, indexado por posición; la clave `_form`
 *                    guarda un error a nivel de línea no atribuible a un campo.
 * `messages` es la lista plana para el toast.
 * `unconfirmed`: el backend no confirmó el resultado (sin respuesta o 5xx; ver
 * `isUnconfirmedFailure`). NO se puede afirmar que no se guardó nada.
 * `stampFailed`: el `400` trae `cfdi`, el timbrado falló; `formError` es el
 * motivo del backend, sin más.
 * `notaCredito`: la nota que la emisión dejó guardada, cuando el `400` la
 * reporta en `nota_credito` (`readStampFailedNota`), con `cfdi` o con otra
 * llave. Es lo ÚNICO que dice con certeza que la nota existe y en qué estatus.
 * `conflict`: `409` de concurrencia. Puede salir del timbrado, que bloquea la
 * nota DESPUÉS de guardarla, así que en una emisión tampoco prueba nada.
 */
export interface ParsedNotaCreditoError {
  formError?: string;
  unconfirmed?: boolean;
  stampFailed?: boolean;
  notaCredito?: StampFailedNota;
  conflict?: boolean;
  fieldErrors: Partial<Record<NotaCreditoHeaderErrorField, string>>;
  lineErrors: Record<number, Record<string, string>>;
  messages: string[];
}

/**
 * Sin respuesta legible: texto NEUTRO, porque el parser también lo usa el
 * borrado (`useDeleteNotaCredito`). El alta lo cambia por el de «Reintentar
 * envío» en su `onError` (EC-1110), que es el único flujo con ese botón.
 */
const UNCONFIRMED_MESSAGE =
  "No se pudo confirmar el resultado: el servidor no respondió a tiempo. Revisa el listado antes de reintentar; si la nota iba a emitirse, pudo emitirse y timbrarse.";


const HEADER_FIELDS: NotaCreditoHeaderErrorField[] = [
  "factura",
  "cliente",
  "folio",
  "motivo",
  "subtotal",
  "impuestos",
  "total",
  "estatus",
  "observaciones",
];

/**
 * Normaliza el error de `POST /finanzas/notas-credito/`.
 *
 * Puerto de `parsePagoError` al contrato de notas de crédito: DRF devuelve la
 * validación del array `nota_credito_detalles` en cualquiera de cuatro formas
 * —string suelto; lista alineada por índice con `{}`/`{campo:[msg]}`; dict con
 * `non_field_errors`; dict con claves numéricas por índice— y se cubren todas
 * porque el guardado es ATÓMICO (`transaction.atomic` en `perform_create`): un
 * error de validación significa que NO se creó nada — ni cabecera huérfana, ni
 * saldo de CxC tocado. La excepción es `cfdi`: el timbrado de una nota `Emitida`
 * corre DESPUÉS de ese guardado, así que su fallo puede llegar con la nota ya
 * escrita (`stampFailed`, y `notaCredito` cuando el backend dice cuál).
 *
 * ─── LA DIFERENCIA CON PAGOS: `factura_detalle` ───────────────────────────
 *
 * El backend valida el parentesco de cada línea en `perform_create`, FUERA del
 * serializer, y lanza `ValidationError({"factura_detalle": "..."})`. Esa llave
 * llega en la RAÍZ del cuerpo, plana y SIN índice: aunque el mensaje habla de
 * una línea concreta, el 400 no dice cuál. Atribuirlo a la línea 0 —o a
 * cualquier otra— señalaría un renglón posiblemente correcto y dejaría el
 * culpable sin marcar, así que se enruta al BANNER del formulario, con el
 * contexto de que el problema está en los conceptos. Tampoco entra en
 * `HEADER_FIELDS`: no existe ningún campo de cabecera con ese nombre donde
 * pudiera pintarse.
 *
 * Siempre devuelve un objeto (nunca `null`): ante un error inesperado deja un
 * `formError` genérico para que el banner siempre aparezca.
 */
export function parseNotaCreditoError(
  error: unknown,
  /** Genérico sin mensaje legible: cada llamador lo redacta para su acción. */
  fallback = "Error al registrar la nota de crédito.",
): ParsedNotaCreditoError {
  const result: ParsedNotaCreditoError = {
    fieldErrors: {},
    lineErrors: {},
    messages: [],
  };

  const pushLineError = (index: number, field: string, message: string) => {
    if (!result.lineErrors[index]) result.lineErrors[index] = {};
    result.lineErrors[index][field] = message;
    result.messages.push(`Concepto ${index + 1}: ${message}`);
  };

  if (!(error instanceof AxiosError)) {
    result.formError = fallback;
    return result;
  }

  // Sin respuesta o 5xx: el cuerpo (si lo hay) no es del backend —p. ej. la
  // página de error de la plataforma— y nunca se muestra. Emitir guarda la nota
  // y luego timbra, así que tampoco se puede decir que no se guardó nada.
  if (isUnconfirmedFailure(error)) {
    result.unconfirmed = true;
    result.formError = UNCONFIRMED_MESSAGE;
    result.messages.push(UNCONFIRMED_MESSAGE);
    return result;
  }

  result.conflict = error.response?.status === 409;
  const data = error.response?.data;

  // Respuesta 4xx en texto plano: solo si es un mensaje (no vacío ni una página
  // HTML); si no, el genérico (EC-1090). Red, timeout y 5xx ya salieron arriba.
  if (typeof data === "string") {
    const text = readableTextBody(data);
    result.formError = text ?? fallback;
    if (text) result.messages.push(text);
    return result;
  }

  // Cuerpo de error como lista de nivel superior — la forma que produce DRF con
  // `raise ValidationError("...")`, que es como llegan los rechazos de ciclo de
  // vida ("No se puede editar una nota de crédito cancelada.").
  if (Array.isArray(data)) {
    const messages = data
      .map((entry) => firstDrfMessage(entry))
      .filter((message): message is string => Boolean(message));
    if (messages.length > 0) {
      result.formError = messages[0];
      result.messages.push(...messages);
    } else {
      result.formError = fallback;
    }
    return result;
  }

  if (!data || typeof data !== "object") {
    result.formError = fallback;
    return result;
  }

  const record = data as Record<string, unknown>;

  // ── Errores a nivel operación ────────────────────────────────────────────
  // Sin `nota_credito` son "todo o nada": nada quedó guardado. Con él, la nota
  // EXISTE (nucleo-erp #848): el timbrado corre después de guardarla y su fallo
  // —o el de la póliza tras un timbre exitoso (#749, llaves `poliza`,
  // `configuracion_contable`, `cuenta_contable`), o un segundo `preparar` que
  // falla porque otra petición cambió la nota (#751, `factura` o `estatus`)—
  // responde con ella. Por eso `nota_credito` se lee con CUALQUIER llave, no
  // solo junto a `cfdi`: es lo único que dice con certeza en qué quedó.
  result.notaCredito = readStampFailedNota(record.nota_credito);
  // `cfdi` primero: al emitir (y en `timbrar/`), el motivo del rechazo de
  // Facturama o de los datos fiscales llega en esa llave. Se muestra tal cual,
  // sin interpretar su texto: el texto no es contrato.
  // Le sigue `estatus` (campo de cabecera, más abajo) y luego el resto.
  const cfdi = firstDrfMessage(record.cfdi);
  if (cfdi) {
    result.stampFailed = true;
    result.formError = cfdi;
    result.messages.push(cfdi);
  }
  const detail = firstDrfMessage(record.detail);
  if (detail) {
    result.formError = result.formError ?? detail;
    result.messages.push(detail);
  }
  const nonField = firstDrfMessage(record.non_field_errors);
  if (nonField) {
    result.formError = result.formError ?? nonField;
    result.messages.push(nonField);
  }

  // ── Parentesco de línea: plano, sin índice → nivel formulario ────────────
  // Ver la nota del docstring. Se resuelve ANTES que los campos de cabecera para
  // que su mensaje sea el que gane el banner, y nunca se enruta a una línea.
  const parentesco = firstDrfMessage(record.factura_detalle);
  if (parentesco) {
    const message = `${parentesco} Revisa los conceptos seleccionados.`;
    result.formError = message;
    result.messages.push(message);
  }

  // ── Errores de cabecera (incluye el techo del saldo en `total`) ──────────
  for (const field of HEADER_FIELDS) {
    const message = firstDrfMessage(record[field]);
    if (message) {
      result.fieldErrors[field] = message;
      result.messages.push(message);
    }
  }

  // ── Errores del detalle (array) ──────────────────────────────────────────
  const detalles = record.nota_credito_detalles;

  if (typeof detalles === "string" && detalles.length > 0) {
    // Un solo mensaje para todo el array.
    result.formError = result.formError ?? detalles;
    result.messages.push(detalles);
  } else if (Array.isArray(detalles)) {
    detalles.forEach((entry, index) => {
      if (!entry) return;
      const entryMessage = firstDrfMessage(entry);
      if (entryMessage) {
        // Elemento string o string[] → error a nivel de línea.
        pushLineError(index, "_form", entryMessage);
        return;
      }
      if (typeof entry === "object") {
        Object.entries(entry as Record<string, unknown>).forEach(
          ([lineField, lineValue]) => {
            const message = firstDrfMessage(lineValue);
            if (!message) return;
            const field = lineField === "non_field_errors" ? "_form" : lineField;
            pushLineError(index, field, message);
          },
        );
      }
    });
  } else if (detalles && typeof detalles === "object") {
    // Dict: `non_field_errors` o claves numéricas por índice.
    Object.entries(detalles as Record<string, unknown>).forEach(([key, value]) => {
      if (key === "non_field_errors") {
        const message = firstDrfMessage(value);
        if (message) {
          result.formError = result.formError ?? message;
          result.messages.push(message);
        }
        return;
      }
      const index = Number(key);
      if (!Number.isInteger(index) || !value || typeof value !== "object") return;
      Object.entries(value as Record<string, unknown>).forEach(
        ([lineField, lineValue]) => {
          const message = firstDrfMessage(lineValue);
          if (!message) return;
          const field = lineField === "non_field_errors" ? "_form" : lineField;
          pushLineError(index, field, message);
        },
      );
    });
  }

  // Junto a `cfdi` o a `nota_credito` el backend puede mandar otras llaves (p. ej.
  // `tipo_cambio`, EC-592, o `poliza`/`configuracion_contable` de #749) que
  // ningún bloque de arriba lee: se suman al motivo en vez de perderse, porque
  // con mensajes ya puestos el fallback no correría.
  if (result.stampFailed || result.notaCredito) {
    const leidas = new Set<string>([
      "cfdi",
      "nota_credito",
      "detail",
      "non_field_errors",
      "factura_detalle",
      "nota_credito_detalles",
      ...HEADER_FIELDS,
    ]);
    Object.entries(record).forEach(([key, value]) => {
      if (leidas.has(key)) return;
      const message = firstDrfMessage(value);
      if (message) result.messages.push(message);
    });
  }

  // Fallback: cualquier otra clave desconocida contribuye al toast.
  if (result.messages.length === 0) {
    Object.entries(record).forEach(([key, value]) => {
      if (key === "nota_credito_detalles") return;
      const message = firstDrfMessage(value);
      if (message) result.messages.push(message);
    });
    if (result.messages.length === 0) {
      result.formError = "Error de validación al registrar la nota de crédito.";
    }
  }

  // Garantía final: si no hubo error de operación ni de campo/línea pero sí un
  // mensaje suelto, se usa como motivo del banner persistente (nunca se deja el
  // motivo real solo en el toast efímero).
  if (
    !result.formError &&
    Object.keys(result.fieldErrors).length === 0 &&
    Object.keys(result.lineErrors).length === 0 &&
    result.messages.length > 0
  ) {
    result.formError = result.messages[0];
  }

  return result;
}

/**
 * Motivo de un fallo del timbrado: el `cfdi` (siempre el primero en `messages`)
 * seguido de cualquier otra llave que el backend mande junto a él (p. ej.
 * `tipo_cambio`, EC-592), para no descartarla en silencio.
 */
export const stampFailureDetail = (parsed: ParsedNotaCreditoError): string =>
  parsed.messages.length > 0 ? parsed.messages.join(" ") : (parsed.formError ?? "");

/**
 * Qué hace el formulario con un alta fallida que NO es un simple error de
 * validación (EC-1110: el alta viaja con `Idempotency-Key`, `usePendingCreate`):
 *
 * - `lost`: la nota PUDO quedar registrada y no se sabe cómo. El envío queda
 *   pendiente (`markLost`): el formulario se bloquea hasta «Reintentar envío»,
 *   que reenvía los mismos bytes con la misma clave y nunca registra otra nota.
 *   `message`: el aviso del banner, o `null` si basta el del envío pendiente
 *   (sin respuesta del servidor).
 * - `cancelled`: el backend reporta la nota `Cancelada` (Facturama rechazó el
 *   timbrado, o #751), con el saldo restituido. El envío se suelta (`clear`) y
 *   el formulario sigue editable para corregir y reenviar: el siguiente envío
 *   lleva una clave NUEVA y registra una nota nueva.
 * - `pending`: el backend reporta la nota `Emitida` y su nota fresca tiene el
 *   timbrado pendiente. El alta sí ocurrió: el formulario se cierra.
 * - `emitted`: el backend reporta la nota `Emitida` y su nota fresca ya está
 *   timbrada (el error llegó después, p. ej. la póliza, #749) o sin CFDI. El
 *   alta sí ocurrió: el formulario se cierra, con el estado real en el aviso.
 */
export type CreateFailureOutcome =
  | { kind: "lost"; message: string | null }
  | { kind: "cancelled"; message: string }
  | { kind: "pending"; message: string }
  | { kind: "emitted"; message: string };

/** Lo que el alta pendiente necesita del envío para nombrar la nota. */
export type NotaCreditoSentMeta = Pick<CreateNotaCreditoPayload, "estatus" | "folio">;

/** Cómo se nombra la nota en los avisos: su folio capturado o su id. */
const notaLabel = (meta: NotaCreditoSentMeta, id: number) => meta.folio?.trim() || `#${id}`;

/**
 * Desenlace de un alta fallida (ver `CreateFailureOutcome`), o `null` si el
 * error prueba que no se guardó nada: el envío se suelta y el siguiente lleva
 * una clave nueva.
 *
 * Sin respuesta legible (red, timeout, 5xx) es `lost` con cualquier estatus:
 * con la clave, «Reintentar envío» resuelve qué quedó sin duplicar nada.
 * `nota_credito` dice en qué quedó la nota, venga con `cfdi` o con otra llave
 * (nucleo-erp #848); es la única puerta a `cancelled`, `pending` y `emitted`.
 * Con `Emitida`, `actual` es la nota FRESCA (el `400` no trae `cfdi_uuid` ni
 * `cfdi_pendiente`): `null` si no se pudo consultar, y entonces es `lost`.
 * Un `nota_credito` con un estatus que un alta no produce es `lost`: no se
 * afirma qué quedó. Un `cfdi` SIN `nota_credito` (factura sin timbrar, datos
 * fiscales) es un error de validación: el backend lo lanza dentro de la
 * transacción del alta, así que no guardó la nota ni la clave (`null`, el
 * motivo del backend tal cual). Un `409` en un alta `Emitida` es `lost`: puede
 * salir del timbrado o de la póliza, DESPUÉS de guardar la nota (el
 * `registro_duplicado` de un índice único, entre ellos). Un borrador no se
 * timbra: su `409` no deja nada.
 */
export const getCreateFailureOutcome = (
  parsed: ParsedNotaCreditoError,
  payload: NotaCreditoSentMeta,
  actual: EmittedNotaCreditoState | null = null,
): CreateFailureOutcome | null => {
  if (parsed.unconfirmed) return { kind: "lost", message: null };
  const nota = payload.estatus === "Emitida" ? parsed.notaCredito : undefined;
  if (nota) {
    const detail = stampFailureDetail(parsed);
    const label = notaLabel(payload, nota.id);
    if (nota.estatus === "Cancelada") {
      return {
        kind: "cancelled",
        message: creditNoteCreateRevertedMessage(
          creditNoteRevertCause(parsed.stampFailed),
          label,
          detail,
        ),
      };
    }
    if (nota.estatus === "Emitida") {
      const { kind, message } = describeEmittedNotaCredito("alta", label, detail, actual);
      return kind === "unknown" ? { kind: "lost", message } : { kind, message };
    }
    return { kind: "lost", message: creditNoteStampFailedMessage("alta", detail) };
  }
  if (payload.estatus === "Emitida" && parsed.conflict) {
    return { kind: "lost", message: CREDIT_NOTE_CREATE_UNCONFIRMED_MESSAGE };
  }
  return null;
};

/**
 * Errores de emisión tras los que `readEmittedNota` ya leyó FRESCA la nota, con
 * su id: `onSettled` no vuelve a pedir ese detalle (`invalidateCreditNoteQueries`
 * con `freshDetailId`). Por objeto de error, así no hay estado que limpiar.
 */
const freshlyReadNotaIds = new WeakMap<object, number>();

/** Id de la nota que ya se leyó fresca tras `error`, si la hubo (para `onSettled`). */
export const freshlyReadNotaId = (error: unknown): number | undefined =>
  error && typeof error === "object" ? freshlyReadNotaIds.get(error) : undefined;

/**
 * Nota FRESCA que una emisión fallida (`error`) dejó `Emitida` (el `400` solo
 * trae `{id, estatus}`), o `null` si no se pudo consultar: entonces no se afirma
 * su timbre. La escribe en `["credit-note-detail", id]` (`fetchFreshNotaCredito`)
 * y lo recuerda para que `onSettled` no la pida dos veces (`freshlyReadNotaId`).
 */
export const readEmittedNota = async (
  queryClient: QueryClient,
  id: number,
  error: unknown,
): Promise<NotaCredito | null> => {
  try {
    const nota = await fetchFreshNotaCredito(queryClient, id);
    if (error && typeof error === "object") freshlyReadNotaIds.set(error, id);
    return nota;
  } catch {
    return null;
  }
};

/**
 * El envío del alta, del primer intento y de «Reintentar envío» (EC-1110). Un
 * `201` con la nota `Cancelada` solo llega en un reenvío tras un rechazo de
 * Facturama (el backend guarda la clave con `201` antes de timbrar): se lanza
 * como `CreditNoteCreateRejectedError` para que lo que quedó se decida por el
 * `estatus` de la nota, igual que su `400`, y no por el código HTTP.
 */
export const sendNotaCredito = async (submission: CreateSubmission): Promise<NotaCredito> => {
  const nota = await createNotaCredito(submission);
  if (nota.estatus === "Cancelada") throw new CreditNoteCreateRejectedError(nota);
  return nota;
};

/** Id del toast de un alta fallida con desenlace (`getCreateFailureOutcome`). */
const CREATE_FAILURE_TOAST_ID = "crear-nota-credito-timbrado";

/**
 * Lo que se dice de una nota que el alta (o su reenvío) dejó registrada, según
 * su estado ACTUAL: un borrador, una emitida timbrada o sin CFDI, o una emitida
 * con el timbrado pendiente (se concilia desde su detalle).
 */
const announceNotaCreditoCreated = (nota: NotaCredito) => {
  // Tras corregir un rechazo (`cancelled`) el reenvío exitoso retira el aviso
  // largo del intento anterior, que si no seguiría en pantalla.
  toast.dismiss(CREATE_FAILURE_TOAST_ID);
  if (nota.estatus !== "Emitida") {
    toast.success("Borrador de nota de crédito guardado");
    return;
  }
  if (nota.cfdi_pendiente === true && !nota.cfdi_uuid) {
    toast.error(creditNoteStampPendingMessage(nota.folio?.trim() || `#${nota.id}`), {
      id: CREATE_FAILURE_TOAST_ID,
      duration: STAMP_FAILED_TOAST_DURATION_MS,
    });
    return;
  }
  toast.success("Nota de crédito emitida correctamente");
};

/** Lo que el alta pudo mover, según lo enviado (ver `useCreateNotaCredito`). */
const refreshNotaCreditoEffects = (
  queryClient: QueryClient,
  meta: NotaCreditoSentMeta | null,
  freshDetailId?: number,
) =>
  invalidateCreditNoteQueries(
    queryClient,
    meta?.estatus === "Borrador" ? "document" : "balances",
    freshDetailId,
  );

/**
 * Lo que recibe la mutación: el envío (clave y cuerpo ya serializado, de
 * `useNotaCreditoPendingCreate`) y el estatus y el folio enviados, para nombrar
 * la nota y decidir qué releer.
 */
export interface CreateNotaCreditoVariables {
  submission: CreateSubmission;
  meta: NotaCreditoSentMeta;
}

/**
 * Llave del alta: con ella en vuelo el asistente no se cierra
 * (`StepWizardDialog`). La comparte «Reintentar envío».
 */
export const createNotaCreditoMutationKey = ["create-nota-credito"] as const;

/**
 * Mutación de alta de nota de crédito. `onServerError` recibe el error ya
 * normalizado para que el formulario lo reparta entre el banner, los campos de
 * cabecera y las líneas, junto con el desenlace de `getCreateFailureOutcome`
 * cuando no es un simple error de validación. El formulario decide con él qué
 * hacer con el envío pendiente (`markLost` o `clear`).
 *
 * Refresca en `onSettled` (`invalidateCreditNoteQueries`) según lo enviado: una
 * nota EMITIDA baja el saldo de la cuenta por cobrar de su factura y puede
 * marcarla `Pagada`, así que con ella se refrescan también la CxC —incluida la
 * lista que alimenta el selector de facturas de este formulario—, la factura y
 * el pedido (`balances`); un borrador solo cambia las notas de la factura
 * (`document`).
 *
 * La factura no se vuelve a consultar antes del POST: el backend rechaza una
 * factura cancelada o en cancelación (`400` en `factura`) y valida el CFDI
 * dentro de la misma transacción que aplica la nota, así que esos rechazos no
 * dejan nada guardado y llegan como errores de validación.
 */
export const useCreateNotaCredito = (
  onServerError?: (
    parsed: ParsedNotaCreditoError,
    outcome: CreateFailureOutcome | null,
  ) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createNotaCreditoMutationKey,
    mutationFn: ({ submission }: CreateNotaCreditoVariables) => sendNotaCredito(submission),
    onSuccess: announceNotaCreditoCreated,
    // Asíncrono: si el backend reporta la nota `Emitida`, su timbre se lee de la
    // nota FRESCA antes de decidir (`readEmittedNota`). TanStack espera la
    // promesa, así que `mutateAsync` no se resuelve hasta que el formulario ya
    // recibió el desenlace.
    onError: async (error, { meta }) => {
      // Un `201` con la nota `Cancelada` (`sendNotaCredito`): el rechazo, sin su
      // motivo. No llega en un primer envío, pero se trata igual que su `400`.
      if (error instanceof CreditNoteCreateRejectedError) {
        const outcome: CreateFailureOutcome = { kind: "cancelled", message: CREDIT_NOTE_REJECTED_REPLAY_MESSAGE };
        onServerError?.({ fieldErrors: {}, lineErrors: {}, messages: [] }, outcome);
        toast.error(outcome.message, { id: CREATE_FAILURE_TOAST_ID, duration: STAMP_FAILED_TOAST_DURATION_MS });
        return;
      }
      const parsed = parseNotaCreditoError(error);
      const reported = meta.estatus === "Emitida" ? parsed.notaCredito : undefined;
      const actual =
        reported?.estatus === "Emitida" ? await readEmittedNota(queryClient, reported.id, error) : null;
      const outcome = getCreateFailureOutcome(parsed, meta, actual);
      onServerError?.(parsed, outcome);

      if (outcome?.message) {
        // Con `pending` y `emitted` el formulario se cierra y el toast es el
        // único aviso; todos traen el motivo largo del backend, así que duran lo
        // suficiente para leerlo.
        toast.error(outcome.message, {
          id: CREATE_FAILURE_TOAST_ID,
          duration: STAMP_FAILED_TOAST_DURATION_MS,
        });
        return;
      }
      // Sin respuesta: el envío quedó pendiente con su clave y el aviso dice
      // que «Reintentar envío» no la registra dos veces (EC-1110). Solo aquí:
      // el parser es neutro, porque también lo usa el borrado.
      if (outcome?.kind === "lost") {
        toast.error(pendingCreateUnconfirmedMessage(error, "nota de crédito"));
        return;
      }
      toast.error(
        parsed.messages.length > 0
          ? parsed.messages.join("\n")
          : parsed.formError ?? "Error al registrar la nota de crédito",
      );
    },
    // También ante un error: un alta emitida guarda la nota antes de timbrarla,
    // así que un fallo del timbrado (o un timeout) pudo dejarla en el listado.
    onSettled: (_nota, error, { meta }) =>
      refreshNotaCreditoEffects(queryClient, meta, freshlyReadNotaId(error)),
  });
};

/** El `X-Error-Code` de la respuesta, tal cual (o `undefined`). */
const errorCodeOf = (error: AxiosError): string | undefined => {
  const raw = AxiosHeaders.from(
    (error.response?.headers ?? {}) as ConstructorParameters<typeof AxiosHeaders>[0],
  ).get("x-error-code");
  return typeof raw === "string" ? raw.trim() : undefined;
};

/**
 * Clasifica el error de «Reintentar envío» de una nota (EC-1110, la opción
 * `classifyRetryError` de `usePendingCreate`) ANTES que la regla común, porque
 * aquí un error puede llegar con la nota YA registrada. Decide por el `estatus`
 * de la nota, nunca por el código HTTP:
 *
 * - `201` con la nota `Cancelada` (`CreditNoteCreateRejectedError`) o `400` con
 *   `nota_credito` `Cancelada`: Facturama la rechazó y el saldo no cambió.
 *   `failed`: el envío se suelta y el formulario sigue editable para corregir y
 *   emitir una nota nueva (con otra clave). El texto lo pone `onFailed`.
 * - `400` con `nota_credito` `Emitida`: la nota existe. Se relee FRESCA
 *   (`readEmittedNota`) y se describe (`describeEmittedNotaCredito`): `resolved`,
 *   el alta se cierra. Si no se pudo releer, `pending`: sigue el envío pendiente.
 * - `400` con `nota_credito` en otro estatus: `pending`, no se afirma nada.
 * - `409 registro_duplicado` de un alta `Emitida`: `pending`. En notas puede
 *   salir de la póliza o del timbre DESPUÉS de guardar la nota, así que no
 *   prueba que no se guardó nada (la regla común lo da por `failed`).
 *
 * Todo lo demás (los `400` sin `nota_credito`, los otros `409`, la red) sigue la
 * regla común (`undefined`).
 */
export const classifyNotaCreditoRetryError = async (
  queryClient: QueryClient,
  error: unknown,
  meta: NotaCreditoSentMeta,
): Promise<PendingRetryOutcome | undefined> => {
  if (error instanceof CreditNoteCreateRejectedError) return { kind: "failed" };
  if (!(error instanceof AxiosError) || !error.response) return undefined;
  if (meta.estatus !== "Emitida") return undefined;
  const parsed = parseNotaCreditoError(error);
  const nota = parsed.notaCredito;
  if (nota) {
    if (nota.estatus === "Cancelada") return { kind: "failed" };
    const label = notaLabel(meta, nota.id);
    const detail = stampFailureDetail(parsed);
    if (nota.estatus === "Emitida") {
      const actual = await readEmittedNota(queryClient, nota.id, error);
      const { kind, message } = describeEmittedNotaCredito("alta", label, detail, actual);
      if (kind === "unknown") return { kind: "pending", message };
      return { kind: "resolved", message, duration: STAMP_FAILED_TOAST_DURATION_MS };
    }
    return { kind: "pending", message: creditNoteStampFailedMessage("alta", detail) };
  }
  if (error.response.status === 409 && errorCodeOf(error) === "registro_duplicado") {
    return { kind: "pending", message: CREDIT_NOTE_CREATE_UNCONFIRMED_MESSAGE };
  }
  return undefined;
};

/**
 * Texto de un rechazo definitivo del reenvío: el de la nota rechazada
 * (`Cancelada`), con el motivo del `cfdi` cuando el `400` lo trae, o el error de
 * validación tal cual.
 */
export const notaCreditoRetryFailureMessage = (error: unknown, meta: NotaCreditoSentMeta): string => {
  if (error instanceof CreditNoteCreateRejectedError) return CREDIT_NOTE_REJECTED_REPLAY_MESSAGE;
  const parsed = parseNotaCreditoError(error);
  const outcome = getCreateFailureOutcome(parsed, meta);
  if (outcome?.kind === "cancelled") return outcome.message;
  return parsed.messages.length > 0
    ? parsed.messages.join("\n")
    : parsed.formError ?? "Error al registrar la nota de crédito";
};

/**
 * El alta de nota de crédito PENDIENTE (EC-1110, `usePendingCreate`): vive en
 * `CreditNoteList`, fuera del diálogo, así que cerrar y volver a abrir no la
 * borra. «Reintentar envío» reenvía el mismo cuerpo con la misma clave; su
 * error se clasifica primero con `classifyNotaCreditoRetryError`. Si la nota
 * quedó registrada (o se resolvió), `onDone` cierra el diálogo.
 */
export const useNotaCreditoPendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<NotaCredito, NotaCreditoSentMeta>({
    mutationKey: createNotaCreditoMutationKey,
    documento: "nota de crédito",
    send: sendNotaCredito,
    // Sin saber qué se envió: todo lo que una nota emitida mueve.
    refresh: () => refreshNotaCreditoEffects(queryClient, null),
    onCreated: announceNotaCreditoCreated,
    onFailed: (error, meta) =>
      toast.error(notaCreditoRetryFailureMessage(error, meta), {
        id: CREATE_FAILURE_TOAST_ID,
        duration: STAMP_FAILED_TOAST_DURATION_MS,
      }),
    classifyRetryError: (error, meta) => classifyNotaCreditoRetryError(queryClient, error, meta),
    onDone,
  });
};

export type NotaCreditoPendingCreate = PendingCreate<NotaCredito, NotaCreditoSentMeta>;
