import { AxiosError } from "axios";
import { isNonJsonResponseError } from "@/src/utils/assertJsonResponse";
import { drfFieldMessage, firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { forbiddenDetailMessage, isForbiddenError, isNotFoundError } from "@/src/utils/drfWriteErrors";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import type {
  RfidReadBatchPayload,
  RfidReadBatchResult,
  RfidReconciliationReadLight,
} from "../interfaces/rfid-reconciliation.interface";

/** Cómo se pinta una lectura en la lista de lecturas de la sesión. */
export type RfidReadTone = "pending" | "ok" | "warn" | "error";

export interface RfidReadFeedback {
  tone: RfidReadTone;
  title: string;
  detail?: string;
}

/** Por qué una lectura por EPC quedó sin asignar (`metadata.motivo`, EC-982). */
export const RFID_READ_MOTIVO_LABELS: Record<string, string> = {
  epc_no_registrado: "EPC no registrado",
  etiqueta_sin_producto: "Etiqueta sin producto",
};

type ReadForReason = Pick<
  RfidReconciliationReadLight,
  "orden_compra_detalle" | "orden_produccion_detalle" | "producto_nombre" | "producto_variante_nombre" | "metadata"
>;

/**
 * Por qué una lectura no sumó a ningún renglón, o `null` si sí sumó:
 * - `metadata.motivo` del backend: el EPC no es de una etiqueta impresa por el
 *   ERP en la empresa, o la etiqueta no tiene producto;
 * - con producto pero sin renglón: el producto no está en la orden;
 * - lecturas viejas por `codigo_tag` sin producto: código no reconocido.
 */
export const unassignedReadReason = (read: ReadForReason): string | null => {
  if (read.orden_compra_detalle !== null || read.orden_produccion_detalle !== null) return null;
  const motivo = typeof read.metadata?.motivo === "string" ? read.metadata.motivo : null;
  if (motivo) return RFID_READ_MOTIVO_LABELS[motivo] ?? motivo;
  const nombre = read.producto_variante_nombre?.trim() || read.producto_nombre?.trim();
  if (read.metadata?.resolved === false || !nombre) return "Código no reconocido";
  return "No es de esta orden";
};

/** Cuántos EPC acepta el backend por tanda. */
export const RFID_READ_BATCH_LIMIT = 200;

/** Largo máximo de un EPC: uno más largo rechazaría la tanda completa. */
export const RFID_EPC_MAX_LENGTH = 120;

/** Cuerpo de una tanda: los EPC tal como los entregó la antena (EC-982). */
export const readBatchPayload = (epcs: readonly string[]): RfidReadBatchPayload => ({ epcs: [...epcs] });

/**
 * Por qué un EPC no se puede mandar, o `null` si sí. Uno vacío o demasiado
 * largo haría que el backend rechazara la tanda completa, así que se aparta
 * antes de mandarla. El largo se mide sobre el texto tal cual, como el backend.
 */
export const epcSendError = (epc: string): string | null => {
  if (!normalizeEpc(epc)) return "EPC vacío.";
  if (epc.length > RFID_EPC_MAX_LENGTH) return `El EPC tiene más de ${RFID_EPC_MAX_LENGTH} caracteres.`;
  return null;
};

/**
 * Cómo se pinta una lectura creada. El backend la guarda aunque no encuentre la
 * etiqueta o el producto no esté en la orden: queda "Sin asignar", con su
 * motivo, y no suma a ningún renglón.
 */
export const readCreatedFeedback = (read: ReadForReason): RfidReadFeedback => {
  const nombre = read.producto_variante_nombre?.trim() || read.producto_nombre?.trim() || undefined;
  const reason = unassignedReadReason(read);
  if (reason === null) return { tone: "ok", title: "Enviada", detail: nombre };
  return { tone: "warn", title: "Enviada · Sin asignar", detail: nombre ? `${reason} · ${nombre}` : reason };
};

const asArray = <T>(value: readonly T[] | undefined): readonly T[] => (Array.isArray(value) ? value : []);

/** Qué pasó con cada pieza de una tanda que el backend procesó (`200`). */
export type RfidReadItemResult =
  | { kind: "creada"; read: RfidReconciliationReadLight }
  /** Ya contaba en este encuadre, o viene dos veces en la tanda (en cualquier forma de su EPC). */
  | { kind: "ya-registrada"; message: string }
  | { kind: "rechazada"; message: string };

/**
 * Resultado de cada EPC de la tanda, en el orden en que se mandó.
 *
 * - `creadas[]` se empareja por `metadata.epc_leido` (lo que mandó el lector,
 *   normalizado), no por `codigo_tag`: ese es el EPC canónico de la etiqueta y
 *   puede ser otro (sin el relleno a 128 bits).
 * - `rechazadas[]` trae el EPC tal como se mandó.
 * - Una pieza que no viene en ninguna de las dos (también si la respuesta no
 *   trae esa forma), o con un motivo desconocido, no se da por registrada.
 */
export const matchBatchResult = (
  epcs: readonly string[],
  result: RfidReadBatchResult,
): RfidReadItemResult[] => {
  const created = new Map<string, RfidReconciliationReadLight>();
  for (const read of asArray(result?.creadas)) {
    const leido = typeof read.metadata?.epc_leido === "string" ? normalizeEpc(read.metadata.epc_leido) : "";
    created.set(leido || normalizeEpc(read.codigo_tag), read);
  }
  const rejected = new Map(asArray(result?.rechazadas).map((item) => [item.epc, item]));
  return epcs.map((epc) => {
    const rejection = rejected.get(epc);
    if (rejection) {
      return rejection.motivo === "repetido_en_tanda" || rejection.motivo === "repetido_en_encuadre"
        ? { kind: "ya-registrada", message: rejection.mensaje }
        : { kind: "rechazada", message: rejection.mensaje };
    }
    const read = created.get(normalizeEpc(epc));
    if (read) return { kind: "creada", read };
    return { kind: "rechazada", message: "El servidor no confirmó esta lectura." };
  });
};

/**
 * Qué hacer cuando la tanda completa falla (no se guardó nada, o no se sabe):
 * - `stop`: `400 {"estatus"}` (se aceptó o canceló en otro lado), `404` o
 *   `403`. La cola se detiene.
 * - `invalid-items`: `400 {"epcs": {"<índice>": [...]}}`. Se apartan esas
 *   piezas y se manda el resto.
 * - `retry`: red, timeout o 5xx. Pudo haberse guardado: se repite LA MISMA
 *   tanda, y lo que ya entró vuelve como `repetido_en_encuadre`.
 * - `rejected`: cualquier otro error. Repetirlo daría lo mismo.
 *
 * El `401` lo resuelve `v1_api` (renueva la sesión o la cierra).
 */
export type RfidReadBatchError =
  | { kind: "stop"; message: string }
  | { kind: "invalid-items"; items: ReadonlyMap<number, string> }
  | { kind: "retry"; message: string }
  | { kind: "rejected"; message: string };

/** Los índices señalados por `400 {"epcs": {"1": [...]}}` que existen en la tanda. */
const invalidBatchItems = (data: unknown, size: number): Map<number, string> => {
  const items = new Map<number, string>();
  const epcs = data && typeof data === "object" ? (data as Record<string, unknown>).epcs : undefined;
  if (!epcs || typeof epcs !== "object" || Array.isArray(epcs)) return items;
  for (const [key, value] of Object.entries(epcs)) {
    const index = Number(key);
    if (Number.isInteger(index) && index >= 0 && index < size) {
      items.set(index, firstDrfMessage(value) ?? "EPC no válido.");
    }
  }
  return items;
};

export const classifyBatchError = (error: unknown, batchSize: number): RfidReadBatchError => {
  if (isNotFoundError(error)) return { kind: "stop", message: "El encuadre ya no está disponible." };
  if (isForbiddenError(error)) {
    return {
      kind: "stop",
      message: forbiddenDetailMessage(error) ?? "No tienes permiso para leer etiquetas en encuadres.",
    };
  }
  if (error instanceof AxiosError) {
    const status = error.response?.status;
    // Un 200 que no es JSON (EC-1104) tampoco dice qué guardó: como un 5xx.
    if (status === undefined || status >= 500 || isNonJsonResponseError(error)) {
      return { kind: "retry", message: extractErrorMessage(error, "El servidor no respondió.") };
    }
    if (status === 400) {
      const estatus = drfFieldMessage(error, "estatus");
      if (estatus) return { kind: "stop", message: estatus };
      const items = invalidBatchItems(error.response?.data, batchSize);
      if (items.size > 0) return { kind: "invalid-items", items };
    }
  }
  return {
    kind: "rejected",
    message: firstDrfFieldMessage(error) ?? extractErrorMessage(error, "No se pudieron registrar las lecturas."),
  };
};

/**
 * EPC como lo guarda y compara el backend (`normalizar_epc`): hex en
 * mayúsculas, sin espacios, `:` ni `-`. Solo para comparar localmente: al
 * backend se manda tal como lo entregó la antena.
 */
export const normalizeEpc = (raw: string | null | undefined): string =>
  (raw ?? "").trim().replace(/[\s:-]/g, "").toUpperCase();
