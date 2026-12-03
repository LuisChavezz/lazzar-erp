/**
 * Reglas PURAS del Paso 1 de los asistentes de alta ("elige el documento"):
 * la lista se relee al abrir, lo elegido se guarda como la fila que el usuario
 * vio y, para decidir y avanzar, se vuelve a buscar en la lista VIGENTE. Las
 * usan `DocumentSelectionList` y los pasos de notas de crédito, CxP, pagos y
 * cobros.
 */

/**
 * La relectura que se hizo al montar FALLÓ después de la última respuesta
 * buena: la lista en caché ya no es la vigente y no se debe elegir con ella.
 * Sin relectura al montar todavía (`isFetchedAfterMount` en `false`), un error
 * viejo no cuenta.
 */
export const readFailedAfterMount = (state: {
  isFetchedAfterMount: boolean;
  errorUpdatedAt: number;
  dataUpdatedAt: number;
}): boolean => state.isFetchedAfterMount && state.errorUpdatedAt > state.dataUpdatedAt;

/**
 * El elemento elegido TAL COMO VIENE en la lista vigente (por su llave), o
 * `null` si la lista ya no lo trae o no hay elección. Es la fila que decide si
 * se avanza y la que llega al Paso 2: sus datos (saldo, banderas) son los de la
 * última lectura, no los del momento en que se eligió.
 */
export const resolveSelectedItem = <T, K>(
  items: readonly T[],
  key: K | null | undefined,
  getKey: (item: T) => K,
): T | null => (key == null ? null : (items.find((item) => getKey(item) === key) ?? null));

/**
 * La cuenta por cobrar elegida en la lista vigente, por `factura_id` (Paso 1
 * del alta de nota de crédito).
 */
export const resolveSelectedCuenta = <T extends { factura_id: number }>(
  cuentas: readonly T[],
  facturaId: number | null | undefined,
): T | null => resolveSelectedItem(cuentas, facturaId, (cuenta) => cuenta.factura_id);

/**
 * Selección múltiple contra la lista vigente: `current` son las filas
 * vigentes de lo elegido, en el ORDEN en que se eligieron; `gone`, lo elegido
 * que la lista ya no trae (se liquidó, se canceló), con la copia que vio el
 * usuario para poder nombrarlo.
 */
export const resolveSelectedItems = <T, K>(
  items: readonly T[],
  selected: readonly T[],
  getKey: (item: T) => K,
): { current: T[]; gone: T[] } => {
  const byKey = new Map(items.map((item) => [getKey(item), item] as const));
  const current: T[] = [];
  const gone: T[] = [];
  for (const item of selected) {
    const fresh = byKey.get(getKey(item));
    if (fresh === undefined) gone.push(item);
    else current.push(fresh);
  }
  return { current, gone };
};

/**
 * Lo que el Paso 1 sabe de su lista: si se puede decidir con ella (cargó, su
 * última lectura no falló y, con `isRefreshing`, ya terminó la relectura al
 * abrir), las filas vigentes de lo elegido y lo que ya no aparece. Mientras
 * carga, se relee o con error, nada cuenta como vigente ni como desaparecido:
 * no se avanza y tampoco se acusa una desaparición que no se puede confirmar.
 */
export const deriveDocumentSelection = <T, K>({
  items,
  selected,
  getKey,
  isLoading,
  isError,
  isRefreshing = false,
}: {
  items: readonly T[];
  selected: readonly T[];
  getKey: (item: T) => K;
  isLoading: boolean;
  isError: boolean;
  /**
   * La relectura al abrir (`refetchOnMount: "always"`) sigue en vuelo: la lista
   * a la vista es la copia en caché y sus saldos pueden ser viejos. Con caché,
   * `isLoading` es `false` durante esa relectura, así que hay que decirlo aparte
   * (`!isFetchedAfterMount`). Si la relectura falla, manda `isError`.
   */
  isRefreshing?: boolean;
}): { isReady: boolean; current: T[]; gone: T[] } => {
  const isReady = !isLoading && !isError && !isRefreshing;
  if (!isReady) return { isReady, current: [], gone: [] };
  return { isReady, ...resolveSelectedItems(items, selected, getKey) };
};

/**
 * Siguiente selección al pulsar `item`. En selección única, pulsar la elegida
 * la quita y pulsar otra la reemplaza; en múltiple, alterna su presencia
 * (agregada al final, en el orden de elección).
 */
export const toggleDocumentSelection = <T, K>(
  mode: "single" | "multiple",
  selected: readonly T[],
  item: T,
  getKey: (item: T) => K,
): T[] => {
  const key = getKey(item);
  const isSelected = selected.some((current) => getKey(current) === key);
  if (mode === "single") return isSelected ? [] : [item];
  return isSelected ? selected.filter((current) => getKey(current) !== key) : [...selected, item];
};
