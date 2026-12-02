import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { patchCachedRowById, patchRowById } from "./cachedRows";

/**
 * Optimista de activar/desactivar (o dar de baja/reactivar) en un catálogo con
 * baja lógica por `activo` (EC-1011).
 *
 * El catálogo vive en caché bajo VARIAS llaves de la misma raíz: el listado
 * (`[raíz, "list"]`) y los selectores de otros módulos (`[raíz, { activo: true }]`,
 * `["bank-accounts"]`…). El cambio se escribe en TODAS las que traen la fila
 * (`patchCachedRowById`), así ningún selector sigue ofreciendo el estado viejo
 * mientras llega el refetch. La fila NO sale de una vista filtrada por `activo`:
 * se marca y la invalidación reconcilia (CLAUDE.md, EC-927).
 *
 * Si la petición falla, `restoreActivo` devuelve SOLO el `activo` de esa fila
 * en cada variante que se tocó, como `useDeletePoliza`: reponer la lista entera
 * desharía lo que otra acción cambió mientras tanto.
 */

/** El `activo` que tenía la fila en una variante, antes del optimista. */
export interface ActivoSnapshot {
  queryKey: QueryKey;
  activo: boolean;
}

type ActivoRow = { id: number; activo: boolean };

/** `activo` de la fila `id` en un arreglo plano en caché, o `undefined`. */
const activoOf = (data: unknown, id: number): boolean | undefined => {
  if (!Array.isArray(data)) return undefined;
  const row = (data as unknown[]).find(
    (item): item is ActivoRow =>
      typeof item === "object" && item !== null && (item as ActivoRow).id === id,
  );
  return typeof row?.activo === "boolean" ? row.activo : undefined;
};

/**
 * Escribe `activo` en la fila `id` de cada variante bajo `root` y devuelve lo
 * que había, para `restoreActivo`. Solo guarda las variantes donde cambia.
 */
export const writeOptimisticActivo = async (
  queryClient: QueryClient,
  root: QueryKey,
  id: number,
  activo: boolean,
): Promise<ActivoSnapshot[]> => {
  const snapshots: ActivoSnapshot[] = [];
  for (const [queryKey, data] of queryClient.getQueriesData({ queryKey: root })) {
    const previous = activoOf(data, id);
    if (previous !== undefined && previous !== activo) snapshots.push({ queryKey, activo: previous });
  }
  await patchCachedRowById<ActivoRow>(queryClient, root, id, (row) => ({ ...row, activo }));
  return snapshots;
};

/** Devuelve a la fila `id` el `activo` previo en cada variante que se tocó. */
export const restoreActivo = (
  queryClient: QueryClient,
  id: number,
  snapshots: readonly ActivoSnapshot[] | undefined,
): void => {
  snapshots?.forEach(({ queryKey, activo }) => {
    queryClient.setQueryData(queryKey, (data: unknown) =>
      patchRowById<ActivoRow>(data, id, (row) => ({ ...row, activo })),
    );
  });
};
