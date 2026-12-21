type ItemKey = string | number;

/**
 * Filas que pinta `SearchableSelectList`, en orden. Pura, para que el orden no
 * dependa de nada más que de lo que recibe:
 *
 * 1. Lo FIJADO (`pinnedKeys`): lo que estaba elegido al abrir la lista o al
 *    cambiar la búsqueda, coincida o no con ella y siga o no elegido.
 * 2. Lo que coincide con la búsqueda, en el orden de `items`, hasta
 *    `maxVisible` filas.
 * 3. Lo AGREGADO al final (`tailKeys`) desde entonces, en el orden en que se
 *    agregó.
 *
 * `addedKeys` es lo que falta agregar al final: lo elegido que no está a la
 * vista (se eligió por otra vía que no es un clic) y, con `maxVisible`, las
 * filas necesarias para que siga habiendo `maxVisible` SIN elegir. Por eso
 * elegir nunca agota la lista ni mueve una fila: solo suma una al final. Ya van
 * incluidas en `rows`; quien llama las guarda para que no desaparezcan al
 * deseleccionar.
 */
export const resolveSelectRows = <T>({
  items,
  matches,
  pinnedKeys,
  tailKeys,
  getKey,
  isSelected,
  maxVisible = Infinity,
}: {
  items: readonly T[];
  /** Los de `items` que coinciden con la búsqueda (todos, sin búsqueda). */
  matches: readonly T[];
  pinnedKeys: ReadonlySet<ItemKey>;
  tailKeys: readonly ItemKey[];
  getKey: (item: T) => ItemKey;
  isSelected: (item: T) => boolean;
  maxVisible?: number;
}): { rows: T[]; addedKeys: ItemKey[]; hiddenCount: number } => {
  const pinned = items.filter((item) => pinnedKeys.has(getKey(item)));
  const rest = matches.filter((item) => !pinnedKeys.has(getKey(item)));
  const base = rest.slice(0, maxVisible);
  const shownKeys = new Set([...pinned, ...base].map(getKey));

  const tail: T[] = [];
  if (tailKeys.length > 0) {
    const itemsByKey = new Map(items.map((item) => [getKey(item), item]));
    for (const key of tailKeys) {
      const item = itemsByKey.get(key);
      if (item === undefined || shownKeys.has(key)) continue;
      shownKeys.add(key);
      tail.push(item);
    }
  }

  const added = items.filter((item) => isSelected(item) && !shownKeys.has(getKey(item)));
  added.forEach((item) => shownKeys.add(getKey(item)));

  const hidden = rest.filter((item) => !shownKeys.has(getKey(item)));
  const unselectedCount = [...pinned, ...base, ...tail].filter((item) => !isSelected(item)).length;
  const refill = hidden.slice(0, Math.max(0, maxVisible - unselectedCount));
  added.push(...refill);

  return {
    rows: [...pinned, ...base, ...tail, ...added],
    addedKeys: added.map(getKey),
    hiddenCount: hidden.length - refill.length,
  };
};
