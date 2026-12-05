import { queryOptions } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getPosition } from "../services/actions";

/**
 * Consulta del detalle de un puesto (`GET /hr/puestos/{id}/`): la única
 * respuesta, fuera del listado completo, que trae `salario_base`. Llave
 * `["positions", id]`, bajo el prefijo que invalidan las mutaciones de puestos.
 * La comparten `usePosition` y quien la pida imperativamente
 * (`ensureQueryData`), así ambos leen la misma entrada de caché.
 */
export const positionDetailQueryOptions = (positionId: number) =>
  queryOptions({
    queryKey: ["positions", positionId],
    queryFn: () => getPosition(positionId),
    retry: retryUnlessClientError,
  });

/** Detalle de un puesto. Sin id válido no consulta. */
export const usePosition = (positionId: number | null | undefined) => {
  const id = typeof positionId === "number" && positionId > 0 ? positionId : 0;
  const { data, hasLoaded, isLoading, isFetching, isInitialError } = useGuardedQuery(
    { ...positionDetailQueryOptions(id), enabled: id > 0 },
    { toastId: "position-detail-refetch-error" },
  );

  return { position: data, hasLoaded, isLoading, isFetching, isInitialError };
};
