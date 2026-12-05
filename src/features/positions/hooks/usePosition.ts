import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getPosition } from "../services/actions";
import type { Position } from "../interfaces/position.interface";

/**
 * Detalle de un puesto (`GET /hr/puestos/{id}/`): la única respuesta, fuera del
 * listado completo, que trae `salario_base`. Sin id válido no consulta. Llave
 * `["positions", id]`, bajo el prefijo que invalidan las mutaciones de puestos.
 */
export const usePosition = (positionId: number | null | undefined) => {
  const id = typeof positionId === "number" && positionId > 0 ? positionId : null;
  const { data, hasLoaded, isLoading, isFetching, isInitialError } = useGuardedQuery<Position>(
    {
      queryKey: ["positions", id],
      queryFn: () => getPosition(id as number),
      enabled: id !== null,
      retry: retryUnlessClientError,
    },
    { toastId: "position-detail-refetch-error" },
  );

  return { position: data, hasLoaded, isLoading, isFetching, isInitialError };
};
