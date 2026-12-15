import { useRef, useState } from "react";
import { useMutation, type MutationKey } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import {
  PENDING_RETRY_CLASSIFY_FAILED_MESSAGE,
  PENDING_RETRY_SERVER_ERROR_HINT,
  classifyPendingRetryError,
  type PendingCreateDocument,
  type PendingRetryOutcome,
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

/**
 * El error de un reenvío ya clasificado por el módulo (`classifyRetryError`),
 * dentro de la mutación: `outcome` `undefined` deja la regla común.
 */
class ClassifiedRetryError {
  constructor(
    readonly error: unknown,
    readonly outcome: PendingRetryOutcome | undefined,
  ) {}
}

/** 5xx seguidos al reintentar a partir de los cuales el aviso sugiere revisar o recargar. */
const SERVER_ERROR_HINT_AFTER = 2;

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
   * Relee todo lo que el alta pudo mover (listas, saldos, bancos, pólizas): al
   * perderse una respuesta y tras cada respuesta del reenvío, porque el
   * documento pudo haberse registrado.
   */
  refresh: () => void;
  /**
   * Lo mismo que hace el alta normal al responder `201` (releer y avisar). El
   * documento puede venir en su estado ACTUAL (aplicado, cancelado…).
   */
  onCreated: (document: T) => void;
  /**
   * Un error definitivo cualquiera del reenvío, como lo trata el `onError` del
   * alta normal (toast e invalidaciones). Nada se guardó.
   */
  onFailed: (error: unknown, meta: M) => void;
  /**
   * El reenvío terminó con el documento registrado (`201`, eliminado después,
   * sin acceso, o la clave ya usada): el alta se cierra, como tras un `201`, para
   * que nada quede listo para reenviar los mismos datos con otra clave.
   */
  onDone?: () => void;
  /**
   * Opcional (EC-1110): clasifica el error del reenvío ANTES que la regla común
   * (`classifyPendingRetryError`), para un módulo cuyo alta puede responder un
   * error con el documento YA registrado (la nota de crédito: un `400` con
   * `nota_credito`). Devolver `undefined` deja la regla común. Puede ser
   * asíncrono (p. ej. releer el documento antes de decidir): corre DENTRO de la
   * mutación del reenvío, así que `isRetrying` y el candado del diálogo
   * (`isMutating`) la cubren. Si lanza, el envío sigue pendiente con su clave.
   * Sin él, el reenvío se clasifica exactamente como antes.
   */
  classifyRetryError?: (
    error: unknown,
    meta: M,
  ) => PendingRetryOutcome | undefined | Promise<PendingRetryOutcome | undefined>;
}

/** Opciones de un "Reintentar envío" disparado con el formulario montado. */
export interface PendingRetryOptions<M> {
  /** Reparte un error definitivo en los campos y las líneas del formulario. */
  onFailed?: (error: unknown, meta: M) => void;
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
 *   bloqueado (`isBlocked`) hasta una respuesta definitiva; se relee todo.
 * - `clear()`: hubo respuesta definitiva (`201` o un error normal, que no
 *   consume la clave): el siguiente envío lleva una clave nueva.
 * - `retry()`: "Reintentar envío". Reenvía el MISMO cuerpo con la MISMA clave.
 *   Ver `classifyPendingRetryError` para lo que hace con cada respuesta.
 */
export function usePendingCreate<T, M>({
  mutationKey,
  documento,
  send,
  refresh,
  onCreated,
  onFailed,
  onDone,
  classifyRetryError,
}: PendingCreateConfig<T, M>) {
  // El envío en curso o perdido; el ref se lee en los handlers (síncrono).
  const submissionRef = useRef<PendingSubmission<M> | null>(null);
  const [lost, setLost] = useState(false);
  // Lo que el módulo guardó del envío perdido (`meta`), para nombrarlo en el
  // aviso aunque el formulario se haya desmontado.
  const [lostMeta, setLostMeta] = useState<M | null>(null);
  // Lo que respondió el último reenvío que no resolvió nada.
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  // Reenvíos seguidos que respondieron 5xx.
  const [serverErrorStreak, setServerErrorStreak] = useState(0);
  // Un segundo clic mientras se reenvía no hace nada (se lee antes del render).
  const retryingRef = useRef(false);

  const reset = () => {
    submissionRef.current = null;
    setLost(false);
    setLostMeta(null);
    setLastAttempt(null);
    setServerErrorStreak(0);
  };

  // Con `classifyRetryError`, la clasificación corre dentro de la mutación: el
  // reenvío sigue "en vuelo" (botón, `isMutating` del diálogo) hasta decidir.
  // Sin él, la mutación es la de siempre.
  const { mutateAsync, isPending: isRetrying } = useMutation({
    mutationKey,
    mutationFn: async ({ submission, meta }: { submission: CreateSubmission; meta: M }) => {
      if (!classifyRetryError) return send(submission);
      try {
        return await send(submission);
      } catch (error) {
        let outcome: PendingRetryOutcome | undefined;
        try {
          outcome = await classifyRetryError(error, meta);
        } catch {
          // El documento pudo registrarse: nunca `failed`, se conserva la clave.
          outcome = { kind: "pending", message: PENDING_RETRY_CLASSIFY_FAILED_MESSAGE };
        }
        throw new ClassifiedRetryError(error, outcome);
      }
    },
  });

  const settleRetry = async (
    submission: PendingSubmission<M>,
    options: PendingRetryOptions<M>,
  ): Promise<"created" | "resolved" | "failed" | "pending"> => {
    let document: T;
    try {
      document = await mutateAsync({ submission: { key: submission.key, body: submission.body }, meta: submission.meta });
    } catch (thrown) {
      const classified = thrown instanceof ClassifiedRetryError ? thrown : null;
      const error = classified ? classified.error : thrown;
      const outcome = classified?.outcome ?? classifyPendingRetryError(error, documento);
      refresh();
      if (outcome.kind === "pending") {
        setLastAttempt(outcome.message);
        setServerErrorStreak((streak) => (outcome.serverError ? streak + 1 : 0));
        toast.error(outcome.message);
        return "pending";
      }
      reset();
      if (outcome.kind === "resolved") {
        if (outcome.duration === undefined) toast.error(outcome.message);
        else toast.error(outcome.message, { duration: outcome.duration });
        onDone?.();
        return "resolved";
      }
      onFailed(error, submission.meta);
      options.onFailed?.(error, submission.meta);
      return "failed";
    }
    reset();
    onCreated(document);
    onDone?.();
    return "created";
  };

  const retry = async (options: PendingRetryOptions<M> = {}): Promise<"created" | "resolved" | "failed" | "pending"> => {
    const submission = submissionRef.current;
    if (!submission || retryingRef.current) return "pending";
    retryingRef.current = true;
    try {
      return await settleRetry(submission, options);
    } finally {
      retryingRef.current = false;
    }
  };

  return {
    /** Respuesta perdida: no se puede capturar otro documento hasta resolverla. */
    isBlocked: lost,
    /** El `meta` del envío pendiente (`null` sin envío perdido). */
    pendingMeta: lostMeta,
    /** Reenvío en vuelo, incluida la clasificación del módulo (`classifyRetryError`). */
    isRetrying,
    /** Lo que respondió el último "Reintentar envío" sin resolver nada. */
    lastAttempt,
    /** Tras varios 5xx seguidos, qué revisar (no descarta el envío pendiente). */
    hint: serverErrorStreak >= SERVER_ERROR_HINT_AFTER ? PENDING_RETRY_SERVER_ERROR_HINT : null,
    begin: (payload: unknown, meta: M): CreateSubmission | null => {
      if (submissionRef.current) return null;
      const submission = { key: newIdempotencyKey(), body: JSON.stringify(payload), meta };
      submissionRef.current = submission;
      return { key: submission.key, body: submission.body };
    },
    markLost: () => {
      if (!submissionRef.current) return;
      setLost(true);
      setLostMeta(submissionRef.current.meta);
      refresh();
    },
    clear: reset,
    retry,
  };
}

export type PendingCreate<T = unknown, M = unknown> = ReturnType<typeof usePendingCreate<T, M>>;
