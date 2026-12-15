import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { isNonJsonResponseError } from "@/src/utils/assertJsonResponse";
import { looksLikeHtml } from "@/src/utils/drfWriteErrors";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { drfLineMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import {
  pendingCreateCancelledMessage,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";
import { createPacking } from "../services/actions";
import type { Packing } from "../interfaces/packing.interface";
import { invalidateAfterPackingCreation } from "../utils/invalidateAfterPackingCreation";

/**
 * Mensajes de "dato desactualizado": el pendiente por empacar cambió entre que
 * se cargó el formulario y se envió (otro packing ya empacó la línea). NO son
 * un error fatal: el Paso 2 recarga el onboarding y deja reintentar. Mismo
 * criterio que picking (`STALE_DATA_RE` en `useCreatePicking`) — las frases
 * exactas del backend difieren ("...por empacar."/"...excede lo pendiente.")
 * pero calzan con el mismo patrón.
 *
 * "las cajas suman X y lo pendiente de empacar es Y" también cuenta: el
 * asistente ya no envía prendas incompletas, así que solo llega si el
 * pendiente cambió (p. ej. subió al cancelarse otro embarque).
 */
const STALE_DATA_RE =
  /ya no tiene cantidad pendiente|excede lo pendiente|lo pendiente de empacar es/i;

/**
 * Campos del encabezado que el backend puede señalar por separado en un `400`
 * (`PackingCreateSerializer.Meta.fields`, menos `picking`/`packing_detalle`,
 * que se tratan aparte arriba). A diferencia de picking —cuyo encabezado son
 * selectores de catálogo que no pueden traer un valor inválido—, aquí son
 * decimales/enteros capturados a mano, así que sí pueden rebotar solos.
 */
const PACKING_HEADER_ERROR_FIELDS = [
  "numero_cajas",
  "peso_total",
  "volumen_total",
  "fecha_inicio",
  "fecha_fin",
  "observaciones",
] as const;

/**
 * `packing_detalle` puede llegar en TRES formas distintas (confirmado contra
 * el backend):
 *  1. Arreglo de strings a nivel de campo del serializer —p. ej. `["This
 *     field is required."]` cuando falta el arreglo completo.
 *  2. STRING plano (no arreglo) para los rechazos de servicio —p. ej.
 *     `"Debe enviar al menos una línea para empacar."` o los de dato
 *     desactualizado—, una forma que picking NO tiene (ahí el equivalente de
 *     servicio siempre llega como arreglo plano a nivel raíz, no anidado bajo
 *     una clave). `firstDrfMessage` ya cubre AMBAS (1) y (2): acepta tanto un
 *     string como un arreglo de strings.
 *  3. Un error POR LÍNEA enviada (forma estándar de un `ListSerializer`
 *     cuando el rechazo es de un CAMPO dentro de una línea, p. ej.
 *     `cantidad_empacada` bajo `min_value=0.0001`): dict con solo las líneas
 *     que fallaron (`{"1": {campo: ["msg"]}}`, DRF 3.18) o lista alineada
 *     (`[{}, {campo: ["msg"]}]`). Es la única forma que `firstDrfMessage` no
 *     resuelve por sí solo; aquí sale el primer mensaje de CADA línea.
 */
const packingDetalleMessages = (value: unknown): string[] => drfLineMessages(value);

/** Primer mensaje de un error DRF anidado, a cualquier profundidad. */
function deepFirstMessage(value: unknown): string | undefined {
  const flat = firstDrfMessage(value);
  if (flat) return flat;
  if (Array.isArray(value)) {
    for (const v of value) {
      const m = deepFirstMessage(v);
      if (m) return m;
    }
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value as Record<string, unknown>)) {
      const m = deepFirstMessage(v);
      if (m) return m;
    }
  }
  return undefined;
}

/**
 * Errores de `cajas`: string o arreglo plano (sale tal cual), error de la lista
 * entera (`{"non_field_errors": [...]}`) o uno por caja, en dict (`{"1":
 * {"contenido": {"0": {...}}}}`, DRF 3.18) o en lista alineada. De cada caja
 * que falló sale su primer mensaje, a cualquier profundidad (`contenido` es a
 * su vez un error por línea), con "Caja N:" antepuesto.
 */
export function cajasMessages(value: unknown): string[] {
  const flat = firstDrfMessage(value);
  if (flat) return [flat];
  const { lines, listMessages } = readDrfLineErrors(value);
  const porCaja = lines.flatMap(({ index, error }) => {
    const m = deepFirstMessage(error);
    return m ? [`Caja ${index + 1}: ${m}`] : [];
  });
  return [...listMessages, ...porCaja];
}

/** El primero de `cajasMessages`. */
export function firstCajasMessage(value: unknown): string | undefined {
  return cajasMessages(value)[0];
}

/**
 * Error de creación de packing, normalizado desde el contrato del backend.
 *
 * Sin campos con input propio en la UI (el Paso 1 es un buscador, no un
 * `FormSelect`, y el Paso 2 no atribuye errores por campo de encabezado): todo
 * error de operación —`picking`, `packing_detalle`, errores de servicio en
 * arreglo plano, de folio— se vuelca a `formError`/`messages` (el banner).
 *
 * `staleData` marca los errores de pendiente desactualizado, que el Paso 2
 * trata recargando datos en lugar de mostrar un error terminal.
 */
export interface ParsedPackingError {
  formError?: string;
  messages: string[];
  staleData: boolean;
  /**
   * No se sabe si el backend guardó el embarque (`isCreateOutcomeUnknown`: red,
   * tiempo o cualquier 5xx). El envío queda pendiente de «Reintentar envío» con
   * la misma `Idempotency-Key` (EC-1082).
   */
  unconfirmed: boolean;
}

/**
 * ¿El backend pudo guardar el embarque aunque la petición fallara? Sin respuesta
 * (red o tiempo) o con cualquier 5xx. Es más amplio que `unconfirmed`, que solo
 * decide el mensaje: un 5xx con JSON conserva el suyo, pero tampoco confirma
 * que no se haya guardado. Un 200 que no es JSON (`isNonJsonResponseError`,
 * EC-1104) tampoco lo confirma.
 */
export const mayHaveSavedPacking = (error: unknown): boolean =>
  error instanceof AxiosError &&
  (!error.response || error.response.status >= 500 || isNonJsonResponseError(error));

/**
 * Normaliza el error de `POST /wms/packings/`. Maneja las DOS formas del
 * contrato: arreglo plano a nivel raíz (`["mensaje"]`, validaciones de
 * contexto o de folio) y objeto con clave (`{"picking": "mensaje"}` /
 * `{"packing_detalle": ...}`, en cualquiera de sus tres formas — ver
 * `packingDetalleMessages`).
 *
 * Siempre devuelve un objeto (nunca `null`): ante un error inesperado deja un
 * `formError` genérico para que el banner de error siempre aparezca.
 */
export function parsePackingError(error: unknown): ParsedPackingError {
  const result: ParsedPackingError = {
    messages: [],
    staleData: false,
    unconfirmed: false,
  };

  const finalize = (): ParsedPackingError => {
    result.staleData = result.messages.some((message) => STALE_DATA_RE.test(message));
    return result;
  };

  if (!(error instanceof AxiosError)) {
    result.formError = "Error al registrar el embarque.";
    return finalize();
  }

  // Sin respuesta legible: pudo guardarse. Nunca el texto crudo de axios.
  if (isCreateOutcomeUnknown(error)) {
    result.formError = pendingCreateUnconfirmedMessage(error, "embarque");
    result.messages.push(result.formError);
    result.unconfirmed = true;
    return finalize();
  }

  const data = error.response?.data;

  // Respuesta en texto plano. Una página HTML no es un mensaje.
  if (typeof data === "string" && data.trim().length > 0 && !looksLikeHtml(data)) {
    result.formError = data;
    result.messages.push(data);
    return finalize();
  }

  // Forma 1: arreglo plano `["mensaje"]` — validaciones de contexto (empresa,
  // sucursal, picking cancelado) o de folio (serie/folio no configurada).
  if (Array.isArray(data)) {
    const messages = data
      .map((entry) => firstDrfMessage(entry))
      .filter((message): message is string => Boolean(message));
    if (messages.length > 0) {
      result.formError = messages[0];
      result.messages.push(...messages);
    } else {
      result.formError = "Error al registrar el embarque.";
    }
    return finalize();
  }

  if (!data || typeof data !== "object") {
    result.formError = "Error al registrar el embarque.";
    return finalize();
  }

  // Forma 2: objeto con clave.
  const record = data as Record<string, unknown>;

  const detail = firstDrfMessage(record.detail);
  if (detail) {
    result.formError = detail;
    result.messages.push(detail);
  }
  const nonField = firstDrfMessage(record.non_field_errors);
  if (nonField) {
    result.formError = result.formError ?? nonField;
    result.messages.push(nonField);
  }

  // `picking` no tiene un slot de error propio en el Paso 2 (se eligió en el
  // Paso 1, sobre un catálogo ya cargado) — se trata como de operación.
  const pickingMessage = firstDrfMessage(record.picking);
  if (pickingMessage) {
    result.formError = result.formError ?? pickingMessage;
    result.messages.push(pickingMessage);
  }

  // `packing_detalle` es el arreglo de líneas: aquí llegan los errores de
  // pendiente desactualizado, de línea ajena al picking, de "al menos una
  // línea" y (vía `packingDetalleMessages`) los de campo por línea que DRF
  // rechaza antes del servicio (cantidad inválida). No hay un input único: el
  // primero va al banner y todos al toast.
  const detalleMessages = packingDetalleMessages(record.packing_detalle);
  if (detalleMessages.length > 0) {
    result.formError = result.formError ?? detalleMessages[0];
    result.messages.push(...detalleMessages);
  }

  // `cajas`: error por caja, cada una con su `contenido` por línea. De cada
  // caja que falló sale su primer mensaje, con la caja antepuesta.
  const cajasErrors = cajasMessages(record.cajas);
  if (cajasErrors.length > 0) {
    result.formError = result.formError ?? cajasErrors[0];
    result.messages.push(...cajasErrors);
  }

  // Campos del ENCABEZADO que el backend puede rechazar por separado. Se
  // recogen SIEMPRE (no solo cuando no hubo ningún otro mensaje): un rechazo
  // de `peso_total` puede llegar acompañado de uno de `packing_detalle`, y
  // dejarlo fuera haría que el usuario corrija la línea, reintente y vuelva a
  // ser rechazado por un peso del que nunca se le avisó. Sin `fieldErrors`:
  // el Paso 2 no atribuye errores por input, todo va al banner.
  for (const field of PACKING_HEADER_ERROR_FIELDS) {
    const message = firstDrfMessage(record[field]);
    if (message) {
      result.formError = result.formError ?? message;
      result.messages.push(message);
    }
  }

  // Fallback: cualquier otra clave desconocida contribuye al banner/toast.
  if (result.messages.length === 0) {
    Object.values(record).forEach((value) => {
      const message = firstDrfMessage(value);
      if (message) result.messages.push(message);
    });
    if (result.messages.length === 0) {
      result.formError = "Error de validación al registrar el embarque.";
    }
  }

  if (!result.formError && result.messages.length > 0) {
    result.formError = result.messages[0];
  }

  return finalize();
}

/** Llave del alta (y de su reenvío): con ella en vuelo no se manda otro embarque. */
export const createPackingMutationKey = ["create-packing"] as const;

/**
 * Lo que sigue a un `201`, del alta o de su reenvío. El reenvío trae el
 * embarque en su estado ACTUAL (nucleo-erp#1814): si ya se canceló, lo dice en
 * vez de darlo por registrado.
 */
const announcePackingCreated = (queryClient: QueryClient, packing: Packing) => {
  void invalidateAfterPackingCreation(queryClient, "saved");
  if (packing.estado === "CANCELADO") toast(pendingCreateCancelledMessage("embarque"), { icon: "ℹ️" });
  else toast.success("Embarque registrado correctamente");
};

/** Avisa el error de un alta o de un reenvío que falló sin registrar nada. */
const announcePackingError = (queryClient: QueryClient, error: unknown, parsed: ParsedPackingError) => {
  // Si el embarque pudo guardarse, se invalida lo mismo que tras un alta
  // exitosa, pero sin releer el Paso 2: la captura sigue a la vista.
  if (mayHaveSavedPacking(error)) void invalidateAfterPackingCreation(queryClient, "unconfirmed");

  if (parsed.staleData) {
    // La recarga apenas empieza: si termina bien o mal lo dice el Paso 2.
    toast("Las cantidades pendientes cambiaron. Revisa las cajas antes de volver a registrar.", {
      icon: "🔄",
    });
    return;
  }

  const toastMessage =
    parsed.messages.length > 0
      ? parsed.messages.join("\n")
      : parsed.formError ?? "Error al registrar el embarque";
  toast.error(toastMessage);
};

/**
 * Mutación para crear un packing con su envío (clave y cuerpo ya serializado,
 * de `usePackingPendingCreate`). `onServerError` recibe el error ya
 * normalizado para que el Paso 2 lo reparta entre el banner y —si
 * `staleData`— dispare la recarga del onboarding.
 *
 * Para los errores de dato desactualizado se usa un toast NEUTRO (no de
 * error): no es un fallo del usuario, solo cambió lo pendiente. El resto sí
 * sale como `toast.error`. Al registrarse, y también si quedó sin confirmar,
 * invalida lo que cambia con un embarque (`invalidateAfterPackingCreation`).
 */
export const useCreatePacking = (onServerError?: (parsed: ParsedPackingError) => void) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createPackingMutationKey,
    mutationFn: (submission: CreateSubmission) => createPacking(submission),
    onSuccess: (packing) => announcePackingCreated(queryClient, packing),
    onError: (error) => {
      const parsed = parsePackingError(error);
      onServerError?.(parsed);
      announcePackingError(queryClient, error, parsed);
    },
  });
};

/**
 * El alta de embarque PENDIENTE (EC-1082, `usePendingCreate`): vive en
 * `PackingForm`, fuera del diálogo, así que cerrar y volver a abrir no la
 * borra. "Reintentar envío" reenvía el mismo cuerpo con la misma clave; si el
 * embarque quedó registrado, `onDone` cierra el diálogo.
 */
export const usePackingPendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<Packing, null>({
    mutationKey: createPackingMutationKey,
    documento: "embarque",
    send: createPacking,
    refresh: () => void invalidateAfterPackingCreation(queryClient, "unconfirmed"),
    onCreated: (packing) => announcePackingCreated(queryClient, packing),
    onFailed: (error) => announcePackingError(queryClient, error, parsePackingError(error)),
    onDone,
  });
};

export type PackingPendingCreate = PendingCreate<Packing, null>;
