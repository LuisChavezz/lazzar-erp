import {
  useMutationState,
  type Mutation,
  type MutationKey,
  type QueryClient,
} from "@tanstack/react-query";
import { cancelCobroMutationKey } from "../utils/cobroCancelAction";
import { applyCobroDraftMutationKey } from "./useApplyCobroDraft";
import { cancelCobroRepMutationKey } from "./useCancelCobroRep";
import { deleteCobroDraftMutationKey } from "./useDeleteCobroDraft";
import { saveCobroMutationKey } from "./useSaveCobro";
import { stampCobroRepMutationKey } from "./useStampCobroRep";

/** Toda escritura sobre UN cobro; cada llave es `[acción, id del cobro]`. */
const WRITE_KEYS: MutationKey[] = [
  saveCobroMutationKey(0),
  applyCobroDraftMutationKey(0),
  deleteCobroDraftMutationKey(0),
  cancelCobroMutationKey(0),
  stampCobroRepMutationKey(0),
  cancelCobroRepMutationKey(0),
];

const pendingWrites = {
  status: "pending" as const,
  predicate: ({ options }: Mutation) => WRITE_KEYS.some((key) => key[0] === options.mutationKey?.[0]),
};

/**
 * ¿Hay una escritura EN CURSO sobre ese cobro? Leído de la `MutationCache`, que
 * sobrevive a un remontaje. No usa `usePendingRecordIds`, que toma el id de las
 * variables: las de varias de estas acciones no lo traen.
 */
export const useCobroWritePending = (cobroId: number | null): boolean => {
  const pendingIds = useMutationState<unknown>({
    filters: pendingWrites,
    select: ({ options }) => options.mutationKey?.[1],
  });
  return cobroId !== null && pendingIds.includes(cobroId);
};

/**
 * Lo mismo, leído de forma SÍNCRONA: para un handler, porque el hook llega un
 * render tarde.
 */
export const isCobroWritePending = (queryClient: QueryClient, cobroId: number): boolean =>
  queryClient
    .getMutationCache()
    .findAll(pendingWrites)
    .some(({ options }) => options.mutationKey?.[1] === cobroId);
