import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { PrecheckError, toPrecheckError, useMutationLock } from "@/src/hooks/useMutationLock";
import { getCobro } from "../services/actions";
import type { Cobro } from "../interfaces/collection.interface";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import { writeCobroRead, writeCobroResult } from "./cobroQueryCache";

/**
 * Al terminar la acción, con cualquier resultado: recibe el resultado, o
 * `undefined` si terminó en error.
 */
interface CobroActionTriggerOptions<TResult> {
  onSettled?: (result: TResult | undefined) => void;
}

/**
 * Disparador de la acción. Sin variables (`TVariables` = `void`, el caso de
 * siempre) recibe solo las opciones; con variables, `variables` es
 * OBLIGATORIO dentro de las opciones, así que omitirlo no compila.
 */
export type CobroActionTrigger<TVariables, TResult = unknown> = [TVariables] extends [void]
  ? (options?: CobroActionTriggerOptions<TResult>) => void
  : (options: CobroActionTriggerOptions<TResult> & { variables: TVariables }) => void;

interface CobroActionConfig<TResult extends { cobro?: Cobro }, TVariables> {
  /** Candado del doble envío, ÚNICO por cobro (`useMutationLock`). */
  mutationKey: QueryKey;
  cobroId: number;
  /**
   * La acción, con el cobro FRESCO del precheck (su estado ya está en las
   * listas y en el detalle). Decide con él (lanza `PrecheckError` para detenerse
   * con un motivo) y hace la petición. Devuelve el cobro vigente, del que se
   * escriben los `resultFields` al terminar; sin `cobro` (no se sabe cuál es el
   * vigente) no escribe nada y todo queda a cargo de la relectura.
   * `variables`: lo que el diálogo pasó al disparar (`undefined` sin variables).
   */
  run: (current: Cobro, variables: TVariables) => Promise<TResult>;
  /**
   * Los campos de estado que cambia ESTA acción, lo único que se escribe de su
   * respuesta (no trae los folios de factura: ver `writeCobroResult`).
   */
  resultFields: readonly (keyof Cobro & string)[];
  onSuccess: (result: TResult) => void | Promise<void>;
  /** Mensaje de un error que no es del precheck (lo que respondió el backend). */
  errorMessage: (error: unknown) => string;
  /**
   * Tras cualquier error, ya avisado por toast. `outcomeUnknown`: la petición se
   * quedó sin respuesta del backend (`isActionOutcomeUnknown`), así que pudo
   * aplicarse.
   */
  onError?: (outcomeUnknown: boolean) => void;
  /** Al terminar, con cualquier resultado. */
  onSettled?: () => void;
}

/**
 * Esqueleto común de una acción irreversible sobre UN cobro (timbrar el REP,
 * cancelar): candado por cobro, retrieve FRESCO del cobro antes de la petición
 * (su fallo se reporta como `PrecheckError`), escritura del estado vigente en
 * las listas y el detalle en caché y el disparador que respeta el candado. Cada hook conserva
 * sus reglas, su endpoint, sus mensajes y sus invalidaciones. Una acción que
 * necesita datos del diálogo (el motivo SAT de cancelar el REP) los declara en
 * `TVariables` y el disparador los exige.
 */
export const useCobroAction = <TResult extends { cobro?: Cobro }, TVariables = void>({
  mutationKey,
  cobroId,
  run,
  resultFields,
  onSuccess,
  errorMessage,
  onError,
  onSettled,
}: CobroActionConfig<TResult, TVariables>) => {
  const queryClient = useQueryClient();
  const { isRunning, isIdle } = useMutationLock(mutationKey);

  const mutation = useMutation<TResult, unknown, TVariables>({
    mutationKey,
    mutationFn: async (variables) => {
      let current: Cobro;
      try {
        current = await getCobro(cobroId);
      } catch (error) {
        throw toPrecheckError(error, "No se pudo consultar el cobro.");
      }
      writeCobroRead(queryClient, current);
      return run(current, variables);
    },
    onSuccess: async (result) => {
      if (result.cobro) await writeCobroResult(queryClient, cobroId, result.cobro, resultFields);
      await onSuccess(result);
    },
    onError: (error) => {
      toast.error(error instanceof PrecheckError ? error.message : errorMessage(error));
      onError?.(isActionOutcomeUnknown(error));
    },
    onSettled: () => onSettled?.(),
  });

  /**
   * Dispara la acción salvo que ya haya una en vuelo para ESTE cobro (consulta
   * síncrona a la caché de mutaciones). `onSettled` corre al terminar, con
   * cualquier resultado. El tipo público (`CobroActionTrigger`) decide si
   * `variables` es obligatorio; aquí basta leerlo.
   */
  const trigger = ((
    options: CobroActionTriggerOptions<TResult> & { variables?: TVariables } = {},
  ) => {
    if (!isIdle()) return;
    mutation.mutate(options.variables as TVariables, {
      onSettled: (result) => options.onSettled?.(result),
    });
  }) as CobroActionTrigger<TVariables, TResult>;

  // `isRunning` cuenta la acción de ESTE cobro la haya disparado quien sea, también
  // una visita anterior a la ruta; `isOwnRunning`, solo la de esta instancia.
  return { trigger, isRunning, isOwnRunning: mutation.isPending, isIdle };
};
