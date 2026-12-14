import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { readableTextBody } from "@/src/utils/requestFailureMessage";
import { createNotaCredito } from "../services/actions";
import type {
  CreateNotaCreditoPayload,
  NotaCredito,
} from "../interfaces/credit-note.interface";
import {
  CREDIT_NOTE_CREATE_UNCONFIRMED_MESSAGE,
  creditNoteCreateRevertedMessage,
  creditNoteRevertCause,
  creditNoteStampFailedMessage,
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
 * validación:
 *
 * - `locked`: la nota PUDO quedar registrada y no se sabe cómo. El formulario se
 *   bloquea: reenviarlo podría crear otra nota y rebajar el saldo dos veces.
 * - `cancelled`: el backend reporta la nota `Cancelada` (Facturama rechazó el
 *   timbrado, o #751), con el saldo restituido. El formulario se desbloquea con
 *   lo capturado para corregir y reenviar (crea una nota nueva).
 * - `pending`: el backend reporta la nota `Emitida` y su nota fresca tiene el
 *   timbrado pendiente. El alta sí ocurrió: el formulario se cierra.
 * - `emitted`: el backend reporta la nota `Emitida` y su nota fresca ya está
 *   timbrada (el error llegó después, p. ej. la póliza, #749) o sin CFDI. El
 *   alta sí ocurrió: el formulario se cierra, con el estado real en el aviso.
 */
export type CreateFailureOutcome =
  | { kind: "locked"; message: string }
  | { kind: "cancelled"; message: string }
  | { kind: "pending"; message: string }
  | { kind: "emitted"; message: string };

/**
 * Desenlace de un alta fallida (ver `CreateFailureOutcome`), o `null` si el
 * error prueba que no se guardó nada.
 *
 * `nota_credito` dice en qué quedó la nota, venga con `cfdi` o con otra llave
 * (nucleo-erp #848); es la única puerta a `cancelled`, `pending` y `emitted`.
 * Con `Emitida`, `actual` es la nota FRESCA (el `400` no trae `cfdi_uuid` ni
 * `cfdi_pendiente`): `null` si no se pudo consultar, y entonces queda `locked`.
 * Un `cfdi` sin `nota_credito` —o con un estatus que un alta no produce— queda
 * `locked`: no se sabe qué quedó. Sin confirmación (sin respuesta, timeout,
 * 5xx) o un `409` también quedan `locked`, solo en un alta `Emitida`: un
 * borrador repetido no mueve ningún saldo.
 */
export const getCreateFailureOutcome = (
  parsed: ParsedNotaCreditoError,
  payload: Pick<CreateNotaCreditoPayload, "estatus" | "folio">,
  actual: EmittedNotaCreditoState | null = null,
): CreateFailureOutcome | null => {
  const nota = payload.estatus === "Emitida" ? parsed.notaCredito : undefined;
  if (nota) {
    const detail = stampFailureDetail(parsed);
    const label = payload.folio?.trim() || `#${nota.id}`;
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
      return { kind: kind === "unknown" ? "locked" : kind, message };
    }
    return { kind: "locked", message: creditNoteStampFailedMessage("alta", detail) };
  }
  if (parsed.stampFailed) {
    return { kind: "locked", message: creditNoteStampFailedMessage("alta", stampFailureDetail(parsed)) };
  }
  if (payload.estatus === "Emitida" && (parsed.unconfirmed || parsed.conflict)) {
    return { kind: "locked", message: CREDIT_NOTE_CREATE_UNCONFIRMED_MESSAGE };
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

/** Id del toast de un alta fallida con desenlace (`getCreateFailureOutcome`). */
const CREATE_FAILURE_TOAST_ID = "crear-nota-credito-timbrado";

/**
 * Mutación de alta de nota de crédito. `onServerError` recibe el error ya
 * normalizado para que el formulario lo reparta entre el banner, los campos de
 * cabecera y las líneas, junto con el desenlace de `getCreateFailureOutcome`
 * cuando no es un simple error de validación.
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
/**
 * Llave del alta: con ella en vuelo el asistente no se cierra
 * (`StepWizardDialog`).
 */
export const createNotaCreditoMutationKey = ["create-nota-credito"] as const;

export const useCreateNotaCredito = (
  onServerError?: (
    parsed: ParsedNotaCreditoError,
    outcome: CreateFailureOutcome | null,
  ) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createNotaCreditoMutationKey,
    mutationFn: createNotaCredito,
    onSuccess: (nota) => {
      // Tras corregir un rechazo (`cancelled`) el reenvío exitoso retira el aviso
      // largo del intento anterior, que si no seguiría en pantalla.
      toast.dismiss(CREATE_FAILURE_TOAST_ID);
      toast.success(
        nota.estatus === "Emitida"
          ? "Nota de crédito emitida correctamente"
          : "Borrador de nota de crédito guardado",
      );
    },
    // Asíncrono: si el backend reporta la nota `Emitida`, su timbre se lee de la
    // nota FRESCA antes de decidir (`readEmittedNota`). TanStack espera la
    // promesa, así que `mutateAsync` no se resuelve hasta que el formulario ya
    // recibió el desenlace.
    onError: async (error, payload) => {
      const parsed = parseNotaCreditoError(error);
      const reported = payload.estatus === "Emitida" ? parsed.notaCredito : undefined;
      const actual =
        reported?.estatus === "Emitida" ? await readEmittedNota(queryClient, reported.id, error) : null;
      const outcome = getCreateFailureOutcome(parsed, payload, actual);
      onServerError?.(parsed, outcome);

      if (outcome) {
        // Con `pending` y `emitted` el formulario se cierra y el toast es el
        // único aviso; todos traen el motivo largo del backend, así que duran lo
        // suficiente para leerlo.
        toast.error(outcome.message, {
          id: CREATE_FAILURE_TOAST_ID,
          duration: STAMP_FAILED_TOAST_DURATION_MS,
        });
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
    onSettled: (_nota, error, payload) =>
      invalidateCreditNoteQueries(
        queryClient,
        payload.estatus === "Emitida" ? "balances" : "document",
        freshlyReadNotaId(error),
      ),
  });
};
