import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { getBankAccountSummary } from "../services/actions";
import { ResumenCuentaBancaria } from "../interfaces/bank-account.interface";

/**
 * Resumen de UNA cuenta bancaria, con clave propia por id.
 *
 * `id` acepta `null` como centinela de "ningún resumen abierto" y la consulta
 * queda deshabilitada en ese caso: el resumen es un endpoint aparte del listado
 * y no debe dispararse mientras el diálogo esté cerrado. Mismo criterio que
 * `useCorteMangaOrderDetail`.
 *
 * No expone el `isError` crudo (ver `useGuardedQuery`): cancelar un movimiento
 * desde el propio diálogo invalida esta llave, y un refetch fallido conserva el
 * resumen pintado y avisa por toast. Un `404` es definitivo (`isNotFound`): la
 * cuenta ya no existe o no es de la empresa.
 */
export const useBankAccountSummary = (id: number | null) => {
  const { data, isLoading, isInitialError, isDefinitiveError, error, refetch, isFetching } =
    useGuardedQuery<ResumenCuentaBancaria>(
      {
        queryKey: ["bank-account-summary", id],
        queryFn: () => getBankAccountSummary(id as number),
        enabled: id !== null && id > 0,
      },
      {
        toastId: "bank-account-summary-refetch-error",
        errorMessage: "No se pudo actualizar el resumen. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );

  return {
    summary: data,
    isLoading,
    isInitialError,
    isNotFound: isDefinitiveError,
    error,
    refetch,
    isFetching,
  };
};
