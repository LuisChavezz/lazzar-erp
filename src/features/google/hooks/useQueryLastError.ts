import { useSyncExternalStore } from "react";
import { hashKey, useQueryClient, type QueryCache, type QueryKey } from "@tanstack/react-query";

/**
 * Avisa a `onChange` solo cuando cambia el estado (`updated`) o se da de baja
 * (`removed`) la consulta `queryHash`. Exportada para su test.
 */
export const subscribeToQueryUpdates = (queryCache: QueryCache, queryHash: string, onChange: () => void) =>
  queryCache.subscribe((event) => {
    if ((event.type === "updated" || event.type === "removed") && event.query.queryHash === queryHash) onChange();
  });

/**
 * El ÚLTIMO error de la consulta `queryKey` tal como lo guarda la caché de
 * TanStack (`null` sin error o tras una respuesta exitosa), también en un
 * refetch fallido con datos ya cargados, donde `useGuardedQuery` deja `error`
 * en `null`. Sirve para reconocer un error que pide otra acción que
 * "Reintentar" (`reconnect_required`) sin cambiar `useGuardedQuery`.
 *
 * Se lee con `useSyncExternalStore` (y no con `getQueryState` en el render)
 * porque es estado externo a React: así el React Compiler no memoiza una
 * lectura vieja, y se conoce ANTES de llamar a `useGuardedQuery` (para su
 * `silent`). En el servidor se lee igual: su `QueryClient` es el de esa
 * petición (sin errores de Google), así que coincide con la hidratación.
 *
 * Solo escucha los cambios de estado (`updated`) y la baja (`removed`) de ESTA
 * consulta. La caché también avisa cuando OTRO componente crea su consulta
 * durante su render (`added`); escuchar eso actualizaba este componente en
 * pleno render del otro ("Cannot update a component while rendering a
 * different component").
 */
export const useQueryLastError = (queryKey: QueryKey): unknown => {
  const queryClient = useQueryClient();
  const queryHash = hashKey(queryKey);
  const read = () => queryClient.getQueryState(queryKey)?.error ?? null;
  return useSyncExternalStore(
    (onChange) => subscribeToQueryUpdates(queryClient.getQueryCache(), queryHash, onChange),
    read,
    read,
  );
};
