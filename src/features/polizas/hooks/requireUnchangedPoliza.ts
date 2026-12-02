import type { QueryClient } from "@tanstack/react-query";
import { PrecheckError, toPrecheckError } from "@/src/hooks/useMutationLock";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import type { Poliza } from "../interfaces/poliza.interface";
import { getPoliza } from "../services/actions";
import {
  POLIZA_GONE_MESSAGE,
  POLIZA_STATUS_CHANGED_MESSAGES,
  type PolizaActionType,
} from "../utils/polizaStaleMessages";
import { writePolizaState } from "./polizaQueryCache";

/** La póliza cambió de estatus desde que se abrió la confirmación. */
export class PolizaChangedError extends PrecheckError {
  constructor(
    message: string,
    /** La póliza recién leída. */
    readonly current: Poliza,
  ) {
    super(message);
  }
}

/** ¿El error dice que la póliza ya no existe? El `404` pudo darlo la lectura previa. */
export const isPolizaGoneError = (error: unknown): boolean =>
  isNotFoundError(error instanceof PrecheckError ? error.cause : error);

/**
 * Lee la póliza del servidor JUSTO ANTES de cancelarla o eliminarla y se detiene
 * (`PolizaChangedError`) si su estatus ya no es el que se confirmó. El backend
 * no frena estos dos casos:
 * - cancelar un borrador que ya se contabilizó genera una contrapóliza que la
 *   confirmación no anunciaba;
 * - eliminar un borrador que ya se canceló lo borra físicamente.
 *
 * Reduce el riesgo, no lo evita: entre esta lectura y la escritura, otra sesión
 * todavía puede cambiarla. Va directo al servicio, sin `fetchQuery`, que
 * reutilizaría una lectura en vuelo y anterior.
 *
 * Si cambió, escribe antes el estado leído en las listas y el detalle: quien
 * llama debe releer después. Si la lectura falla, lanza `PrecheckError` con el
 * error original en `cause`: la acción no salió.
 */
export const requireUnchangedPoliza = async (
  queryClient: QueryClient,
  expected: Pick<Poliza, "id" | "estatus">,
  action: PolizaActionType,
): Promise<void> => {
  let current: Poliza;
  try {
    current = await getPoliza(expected.id);
  } catch (error) {
    if (isNotFoundError(error)) throw new PrecheckError(POLIZA_GONE_MESSAGE, { cause: error });
    throw toPrecheckError(error, "No se pudo consultar la póliza.");
  }
  if (current.estatus === expected.estatus) return;
  await writePolizaState(queryClient, expected.id, current);
  throw new PolizaChangedError(POLIZA_STATUS_CHANGED_MESSAGES[action](current.estatus), current);
};
