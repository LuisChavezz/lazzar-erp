import { useState } from "react";

interface GuardedRead<T> {
  data: T | undefined;
  dataUpdatedAt: number;
  isFetching: boolean;
  isFetchedAfterMount: boolean;
  isInitialError: boolean;
}

/**
 * ¿La consulta ya se leyó CON ÉXITO desde que se montó este componente (la
 * apertura del diálogo)?
 *
 * - `data`: `undefined` hasta esa lectura, aunque la caché traiga una copia de
 *   antes. Una vez leída, un refetch fallido la conserva.
 * - `hasFailed`: la lectura de esta apertura falló, haya o no una copia vieja.
 *
 * Sin `data` ni `hasFailed` se sigue cargando. Eso incluye una consulta en
 * pausa por falta de conexión, que TanStack no reporta ni como carga ni como
 * error.
 */
export const useOpeningRead = <T>({
  data,
  dataUpdatedAt,
  isFetching,
  isFetchedAfterMount,
  isInitialError,
}: GuardedRead<T>) => {
  const [updatedAtOnMount] = useState(dataUpdatedAt);
  const isStaleCopy = data !== undefined && dataUpdatedAt === updatedAtOnMount;

  return {
    data: isStaleCopy ? undefined : data,
    hasFailed: isInitialError || (isStaleCopy && isFetchedAfterMount && !isFetching),
  };
};
