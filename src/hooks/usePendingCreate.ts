import { useRef, useState } from "react";
import { useMutation, type MutationKey } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import {
  classifyPendingRetryError,
  type PendingCreateDocument,
} from "@/src/utils/pendingCreateOutcome";

/** Un envío de alta: su `Idempotency-Key` y el cuerpo EXACTO que viajó. */
export interface CreateSubmission {
  key: string;
  /** El JSON serializado una sola vez: cada reenvío manda estos mismos bytes. */
  body: string;
}

interface PendingSubmission<M> extends CreateSubmission {
  /** Lo que el módulo necesita para nombrar los errores del reenvío (sus líneas). */
  meta: M;
}

export interface PendingCreateConfig<T, M> {
  /**
   * La llave de la mutación del alta. El reenvío la comparte: con él en vuelo
   * el asistente no se cierra (`StepWizardDialog`).
   */
  mutationKey: MutationKey;
  documento: PendingCreateDocument;
  /** `POST` con el cuerpo ya serializado y la clave en `Idempotency-Key`. */
  send: (submission: CreateSubmission) => Promise<T>;
  /**
   * Lo mismo que hace el alta normal al responder `201` (releer y avisar). El
   * documento puede venir en su estado ACTUAL (aplicado, cancelado…).
   */
  onCreated: (document: T) => void;
  /** Texto de un error definitivo cualquiera, como lo muestra el alta normal. */
  describeError: (error: unknown, meta: M) => string;
}

/**
 * Envío de alta PENDIENTE de un módulo (EC-1030): la clave, el cuerpo exacto y
 * si la respuesta se perdió. Vive en la LISTA, fuera del diálogo, que Radix
 * desmonta al cerrar: cerrar y volver a abrir no lo borra (mismo criterio que
 * `usePolizaCreateRecovery`). No sobrevive a recargar ni a salir de la página.
 *
 * - `begin(payload, meta)`: el primer envío. Genera la clave y serializa el
 *   cuerpo una vez. Con un envío pendiente devuelve `null`: no se captura otro.
 * - `markLost()`: el envío se quedó sin respuesta. Queda pendiente y el módulo
 *   bloqueado (`isBlocked`) hasta una respuesta definitiva.
 * - `clear()`: hubo respuesta definitiva (`201` o un error normal, que no
 *   consume la clave): el siguiente envío lleva una clave nueva.
 * - `retry()`: "Reintentar envío". Reenvía el MISMO cuerpo con la MISMA clave.
 */
export function usePendingCreate<T, M>({
  mutationKey,
  documento,
  send,
  onCreated,
  describeError,
}: PendingCreateConfig<T, M>) {
  // El envío en curso o perdido; el ref se lee en los handlers (síncrono).
  const submissionRef = useRef<PendingSubmission<M> | null>(null);
  const [lost, setLost] = useState(false);
  // Lo que respondió el último reenvío que no resolvió nada.
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  // Un segundo clic mientras se reenvía no hace nada (se lee antes del render).
  const retryingRef = useRef(false);

  const reset = () => {
    submissionRef.current = null;
    setLost(false);
    setLastAttempt(null);
  };

  const { mutateAsync, isPending: isRetrying } = useMutation({
    mutationKey,
    mutationFn: (submission: CreateSubmission) => send(submission),
  });

  const retry = async (): Promise<"created" | "resolved" | "pending"> => {
    const submission = submissionRef.current;
    if (!submission || retryingRef.current) return "pending";
    retryingRef.current = true;
    let document: T;
    try {
      document = await mutateAsync({ key: submission.key, body: submission.body });
    } catch (error) {
      retryingRef.current = false;
      const outcome = classifyPendingRetryError(error, documento);
      if (outcome.kind === "pending") {
        setLastAttempt(outcome.message);
        toast.error(outcome.message);
        return "pending";
      }
      reset();
      toast.error(outcome.kind === "resolved" ? outcome.message : describeError(error, submission.meta));
      return "resolved";
    }
    retryingRef.current = false;
    reset();
    onCreated(document);
    return "created";
  };

  return {
    /** Respuesta perdida: no se puede capturar otro documento hasta resolverla. */
    isBlocked: lost,
    isRetrying,
    /** Lo que respondió el último "Reintentar envío" sin resolver nada. */
    lastAttempt,
    begin: (payload: unknown, meta: M): CreateSubmission | null => {
      if (submissionRef.current) return null;
      const submission = { key: newIdempotencyKey(), body: JSON.stringify(payload), meta };
      submissionRef.current = submission;
      return { key: submission.key, body: submission.body };
    },
    markLost: () => {
      if (submissionRef.current) setLost(true);
    },
    clear: reset,
    retry,
  };
}

export type PendingCreate<T = unknown, M = unknown> = ReturnType<typeof usePendingCreate<T, M>>;
