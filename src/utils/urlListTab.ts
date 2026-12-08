/**
 * Pestaña de una lista en la URL (`?tab=`), fuera de la definición de su tabla
 * en modo servidor: las pestañas que reparten el MISMO conjunto por estatus
 * (En curso / Terminadas) comparten filtros, búsqueda y orden, y la pestaña
 * solo decide qué estatus se piden. Todo lo de aquí es PURO, para probarlo sin
 * React; el hook es `useUrlListTab`.
 */

/** La pestaña de la URL, o `fallback` si falta o no es una de `tabs`. */
export const parseUrlListTab = <const T extends string>(
  tabs: readonly T[],
  raw: string | null | undefined,
  fallback: T,
): T => ((tabs as readonly string[]).includes(raw ?? "") ? (raw as T) : fallback);

/**
 * Query al cambiar a `next`: la pestaña por defecto se representa con la
 * AUSENCIA del parámetro, y se quitan `page` (la página de una pestaña no
 * existe en la otra) y `resetKeys` (filtros que solo valen dentro de una
 * pestaña, como el estatus). Devuelve `null` si la URL ya está en `next`.
 */
export const urlListTabQuery = (
  current: URLSearchParams,
  next: string,
  {
    param = "tab",
    defaultTab,
    resetKeys = [],
  }: { param?: string; defaultTab: string; resetKeys?: readonly string[] },
): URLSearchParams | null => {
  const raw = current.get(param);
  if (next === defaultTab ? raw === null : raw === next) return null;
  const query = new URLSearchParams(current);
  if (next === defaultTab) query.delete(param);
  else query.set(param, next);
  query.delete("page");
  for (const key of resetKeys) query.delete(key);
  return query;
};
