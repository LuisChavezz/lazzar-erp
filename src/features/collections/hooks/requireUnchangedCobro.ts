import type { QueryClient } from "@tanstack/react-query";
import { PrecheckError, toPrecheckError } from "@/src/hooks/useMutationLock";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import type { Cobro, CreateCobroPayload } from "../interfaces/collection.interface";
import { getCobro } from "../services/actions";
import {
  COBRO_DRAFT_CHANGED_MESSAGE,
  COBRO_DRAFT_CHANGED_NOTE,
  COBRO_DRAFT_NOT_DRAFT_MESSAGE,
  COBRO_DRAFT_NOT_DRAFT_NOTE,
  isSentCobro,
} from "../utils/cobroDraft";
import { writeCobroRead } from "./cobroQueryCache";

/** El borrador ya no es el que llenó el formulario: no se puede volver a enviar. */
export class CobroStaleError extends PrecheckError {
  constructor(
    message: string,
    /** Aviso fijo del formulario: qué pasó y cómo seguir. */
    readonly note: string,
    /** Ya no es `Borrador`: aplicarlo o cancelarlo pudo mover saldos. */
    readonly isNotDraft: boolean,
  ) {
    super(message);
  }
}

const READ_FAILED_MESSAGE = "No se pudo consultar el cobro. Intenta de nuevo.";

/** ¿El `404` lo dio la lectura previa? El cobro ya no existe o no se puede ver. */
export const isCobroGoneError = (error: unknown): boolean =>
  error instanceof PrecheckError && isNotFoundError(error.cause);

/**
 * Lee el cobro del servidor JUSTO ANTES de guardar o aplicar su borrador, y se
 * detiene (`CobroStaleError`) si cambió desde la lectura que llenó el formulario
 * (`baseUpdatedAt`) o si ya no es `Borrador`: guardar reemplaza TODAS las líneas
 * (EC-1177). Un guardado ajeno que no cambió ningún dato también cuenta.
 *
 * `unanswered` es el último envío de ESE formulario que se quedó sin respuesta: si
 * el cobro quedó exactamente así, el cambio es propio y se sigue. Devuelve el
 * `updated_at` leído, la nueva base.
 *
 * Reduce el riesgo, no lo evita: entre esta lectura y el `PATCH`, otra sesión
 * todavía puede cambiarlo. Va directo al servicio, sin `fetchQuery`, que
 * reutilizaría una lectura en vuelo y anterior. Si la lectura falla, lanza
 * `PrecheckError` con el error original en `cause`: el `PATCH` no salió.
 */
export const requireUnchangedCobro = async (
  queryClient: QueryClient,
  cobroId: number,
  { baseUpdatedAt, unanswered }: { baseUpdatedAt: string; unanswered: CreateCobroPayload | null },
): Promise<string> => {
  let current: Cobro;
  try {
    current = await getCobro(cobroId);
  } catch (error) {
    // El `detail` de un 404 no es un texto para el usuario ("No Cobro matches…").
    if (isNotFoundError(error)) throw new PrecheckError(READ_FAILED_MESSAGE, { cause: error });
    throw toPrecheckError(error, READ_FAILED_MESSAGE);
  }
  if (current.estatus !== "Borrador") {
    writeCobroRead(queryClient, current);
    throw new CobroStaleError(COBRO_DRAFT_NOT_DRAFT_MESSAGE, COBRO_DRAFT_NOT_DRAFT_NOTE, true);
  }
  const isOwnChange = unanswered !== null && isSentCobro(unanswered, current);
  if (current.updated_at !== baseUpdatedAt && !isOwnChange) {
    throw new CobroStaleError(COBRO_DRAFT_CHANGED_MESSAGE, COBRO_DRAFT_CHANGED_NOTE, false);
  }
  return current.updated_at;
};
