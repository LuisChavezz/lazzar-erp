import { useIsMutating } from "@tanstack/react-query";
import { selectMutationRecordId } from "@/src/utils/mutationRecordId";

/**
 * ¿Tiene el registro `id` una mutación EN CURSO bajo `mutationKey`? Versión
 * reactiva de `isRecordMutating`, para PINTAR (el `busy` de un diálogo): llega
 * un render tarde, así que el candado contra el doble disparo sigue siendo
 * `isRecordMutating`, que lee la `MutationCache` de forma síncrona.
 */
export const useIsRecordMutating = (mutationKey: readonly unknown[], id: number | null): boolean =>
  useIsMutating({
    mutationKey: [...mutationKey],
    predicate: (mutation) => id !== null && selectMutationRecordId(mutation) === id,
  }) > 0;
