/** Filtros de `GET /wms/etiquetas-rfid/scans/` (nucleo-erp#1331 y #1459). */
export interface RfidScansParams {
  /** Solo lecturas que cruzan con una etiqueta impresa por el ERP. */
  soloMatch: boolean;
  /** Solo las lecturas de este lector (`?lector=`). `null`/ausente = todos, como antes. */
  lector?: number | null;
  /** Solo lecturas con `id` mayor (cursor, EC-982). Sin él, las más recientes como siempre. */
  despuesDeId?: number;
  /** Cuántas lecturas (1-200, default del backend 50). */
  limite?: number;
  /** `unicos=1`: la última lectura de cada EPC. Ausente = sí, como siempre. */
  unicos?: boolean;
}

/** Tope de `limite` en el backend: lo que pide una captura con cursor. */
export const RFID_FEED_CURSOR_LIMIT = 200;

/**
 * `limite` del arranque del cursor (EC-997): de esa respuesta solo se usa su
 * `cursor` (EC-998) y no se entrega nada, así que se pide lo mínimo. Va sin
 * `solo_match` ni `unicos` (solo con `lector`). El backend calcula `cursor`
 * sobre TODAS las lecturas del lector, no solo las que ya cruzan con una
 * etiqueta: si no, una lectura vieja que se liga después
 * (`ligar_lecturas_previas`, etiqueta impresa tras leerla) quedaría por
 * encima del cursor y entraría como pieza nueva.
 */
export const RFID_FEED_BOOTSTRAP_LIMIT = 1;

/**
 * Lo que cambia en cada página de una captura con cursor, sobre sus filtros
 * (`soloMatch`, `lector`): sin cursor todavía, el arranque con
 * `RFID_FEED_BOOTSTRAP_LIMIT` y sin `solo_match` ni `unicos`; con cursor, los
 * filtros de la captura y el tope (`RFID_FEED_CURSOR_LIMIT`) después de ese
 * `id`. Se esparce DESPUÉS de los filtros, para que el arranque los anule.
 */
export const cursorFeedPageParams = (
  cursor: number | null,
): Pick<RfidScansParams, "limite" | "despuesDeId"> & Partial<Pick<RfidScansParams, "soloMatch" | "unicos">> =>
  cursor === null
    ? { limite: RFID_FEED_BOOTSTRAP_LIMIT, soloMatch: false, unicos: false }
    : { limite: RFID_FEED_CURSOR_LIMIT, despuesDeId: cursor };

/**
 * Query string de `scans/`. `unicos=1` salvo con `unicos: false` (solo el
 * arranque del cursor); `solo_match`, `lector`,
 * `despues_de_id` y `limite` solo si se piden. Sin los dos últimos queda
 * exactamente la petición de siempre (la del monitor); las capturas con
 * cursor (Recepción, Surtido y el encuadre) mandan `cursorFeedPageParams`.
 */
export const rfidScansQueryParams = ({ soloMatch, lector, despuesDeId, limite, unicos = true }: RfidScansParams) => ({
  ...(unicos ? { unicos: 1 } : {}),
  ...(soloMatch ? { solo_match: 1 } : {}),
  ...(lector ? { lector } : {}),
  ...(despuesDeId !== undefined ? { despues_de_id: despuesDeId } : {}),
  ...(limite !== undefined ? { limite } : {}),
});

let cursorFeedMounts = 0;

/**
 * Identificador de un montaje de `useRfidCursorScans`, distinto en cada uno.
 * `useId` no sirve: depende de la posición en el árbol y se repite al volver
 * a montar en el mismo lugar (Detener → Iniciar en `ScanCapture`).
 */
export const nextCursorFeedMount = () => {
  cursorFeedMounts += 1;
  return cursorFeedMounts;
};

/**
 * Llave de la consulta con cursor. Lleva el montaje además de la sesión: la
 * sesión vuelve a 0 en cada montaje, y con la misma llave un montaje nuevo
 * heredaría la consulta del anterior mientras su sondeo sigue en vuelo
 * (`gcTime: 0` solo quita consultas inactivas) y, con datos en caché y el
 * `staleTime` global, no arrancaría hasta el siguiente intervalo. Cada llave
 * se quita de la caché en cuanto su consulta queda sin observadores ni sondeo.
 */
export const rfidCursorScansKey = (soloMatch: boolean, lector: number | null, mount: number, session: number) =>
  ["rfid-scans", "cursor", soloMatch, lector, mount, session] as const;

/**
 * Corre un sondeo y avisa cómo terminó (`report(true)` si falló, `false` si
 * respondió), sin cambiar su resultado: el error se vuelve a lanzar. Alimenta
 * el "sin respuesta del lector" de la tira mientras el ÚLTIMO sondeo falla;
 * `isInitialError` solo cubre una sesión que nunca respondió (EC-997).
 */
export const withPollOutcome = async <T>(poll: () => Promise<T>, report: (failed: boolean) => void): Promise<T> => {
  let result: T;
  try {
    result = await poll();
  } catch (error) {
    report(true);
    throw error;
  }
  report(false);
  return result;
};

/**
 * Lo que una captura con cursor conserva entre sondeos y, si `continua`,
 * entre sus tramos de lectura (EC-997): el cursor, el lector al que
 * pertenece, los EPC ya entregados y la bandeja de lo que trajo un sondeo.
 *
 * - `continua: true` (Recepción y Surtido: una por formulario, la crea el
 *   panel): Detener → Iniciar desmonta la tira, pero al reanudar se sigue
 *   desde el último cursor, así que entra todo lo leído desde el último
 *   sondeo (también en la pausa) y un EPC ya contado en el formulario no
 *   vuelve a sumar. Un sondeo en vuelo al detener deja sus lecturas en la
 *   bandeja (se entregan al reanudar) y, si su sesión sigue vigente, mueve el
 *   cursor; si no, la sesión nueva las vuelve a pedir desde el cursor de antes.
 * - `continua: false` (el encuadre, y quien no pase una): cada sesión empieza
 *   de cero, como siempre.
 *
 * Con otro lector siempre empieza de cero: el cursor de un lector no sirve
 * para otro. Cerrar el formulario descarta la memoria con el panel.
 */
export class RfidFeedMemory<T extends { id: number; epc: string }> {
  readonly outbox = new ScanOutbox<T>();
  cursor: number | null = null;
  lector: number | null = null;
  /** Sesión dueña del cursor (`rfidCursorScansKey` sin prefijo); `null` sin empezar. */
  sesion: string | null = null;
  vistos = new Set<string>();

  constructor(readonly continua: boolean) {}

  /** Lo llama el primer sondeo de cada sesión: sigue o empieza de cero. */
  empezar(sesion: string, lector: number | null): void {
    if (this.sesion === sesion) return;
    const sigue = this.continua && this.lector === lector && this.cursor !== null;
    this.sesion = sesion;
    if (sigue) return;
    this.cursor = null;
    this.lector = lector;
    this.vistos = new Set();
  }

  /** Mueve el cursor solo si `sesion` sigue siendo la dueña: una respuesta tardía no mueve otra. */
  avanzar(sesion: string, cursor: number): void {
    if (this.sesion === sesion) this.cursor = cursor;
  }
}

/**
 * Entrega a `onEpc`, en orden, cada lectura cuyo EPC no está en `vistos` (y lo
 * anota). Devuelve cuántas entregó y, si entregó alguna, llama `onFin` UNA
 * vez al terminar la tanda, para que quien escucha actualice su estado de una
 * sola vez (la tira de la antena, EC-997).
 */
export const entregarNuevas = <T extends { epc: string }>(
  scans: readonly T[],
  vistos: Set<string>,
  onEpc: (scan: T) => void,
  onFin?: () => void,
): number => {
  let nuevas = 0;
  for (const scan of scans) {
    if (vistos.has(scan.epc)) continue;
    vistos.add(scan.epc);
    nuevas += 1;
    onEpc(scan);
  }
  if (nuevas > 0) onFin?.();
  return nuevas;
};

/** Sesión de una captura con cursor: qué lector se lee y en qué sesión va. */
export interface CursorFeedSession {
  enabled: boolean;
  lector: number | null;
  session: number;
}

/**
 * Siguiente sesión de una captura con cursor. Empieza una nueva (y con ella un
 * cursor nuevo) al encender la lectura y al cambiar de lector mientras está
 * encendida, `null` → lector incluido (el catálogo carga después del primer
 * render). El cursor de un lector no sirve para otro: si el anterior llevaba
 * días sin leer, `despues_de_id` con su `id` traería todo lo que el nuevo leyó
 * desde entonces (EC-997). Apagar o cambiar de lector en pausa no empieza nada:
 * la sesión empieza al encender. Sin cambios devuelve el mismo objeto.
 */
export const nextCursorFeedSession = (
  prev: CursorFeedSession,
  enabled: boolean,
  lector: number | null,
): CursorFeedSession => {
  if (prev.enabled === enabled && prev.lector === lector) return prev;
  const restart = enabled && (!prev.enabled || prev.lector !== lector);
  return { enabled, lector, session: restart ? prev.session + 1 : prev.session };
};

/** Lo que una captura usa de cada respuesta de `scans/` (`RfidScansResponse`). */
export interface RfidFeedPage<T> {
  scans: readonly T[];
  cursor: number;
}

/**
 * Un paso del cursor de una captura (EC-982). El cursor siguiente es SIEMPRE el
 * `cursor` de la respuesta (EC-998), tal cual. La primera respuesta (`cursor`
 * `null`) solo fija el punto de partida y no entrega nada, así que lo leído
 * antes de empezar nunca se manda. Las siguientes entregan las lecturas
 * posteriores al cursor, en orden de `id` ascendente (el orden en que se
 * leyeron).
 *
 * Nunca `max(cursor, ids)`: el backend fija el cursor de arranque ANTES de
 * leer `scans`, así que una lectura que entra en medio viene con un `id` mayor.
 * Es posterior al inicio: avanzar hasta ella la perdería, y con el cursor tal
 * cual sale en el siguiente sondeo.
 *
 * Sin un `cursor` válido (un backend anterior a EC-998) lanza, y el sondeo
 * falla sin mover nada: seguir desde 0 sumaría todo el historial del lector.
 */
export const advanceFeedCursor = <T extends { id: number }>(
  cursor: number | null,
  page: RfidFeedPage<T>,
): { cursor: number; fresh: T[] } => {
  if (!Number.isInteger(page.cursor) || page.cursor < 0) {
    throw new Error("La respuesta de scans/ no trae un cursor válido.");
  }
  if (cursor === null) return { cursor: page.cursor, fresh: [] };
  return {
    cursor: page.cursor,
    fresh: page.scans.filter((scan) => scan.id > cursor).sort((a, b) => a.id - b.id),
  };
};

/** Cuántas páginas llenas se piden seguidas en un solo sondeo (200 × 25 = 5000 lecturas). */
export const RFID_FEED_MAX_PAGES_PER_POLL = 25;

/**
 * Un sondeo con cursor completo (EC-984): con `despues_de_id` el backend
 * devuelve las lecturas en `id` ASCENDENTE, las primeras `limite`. Si una
 * página viene llena quedan más, así que se pide la siguiente de inmediato,
 * sin esperar al próximo intervalo, hasta que una venga incompleta: una
 * tarima completa frente a la antena se vacía en un solo sondeo.
 *
 * - La primera petición de una sesión (`cursor` `null`) solo fija el cursor y
 *   no pagina (ver `advanceFeedCursor`).
 * - Tope de `maxPages` páginas por sondeo; lo que quede llega en el siguiente.
 * - Un error en la PRIMERA página se propaga (el sondeo falla y el cursor no
 *   se mueve). En una página posterior se corta ahí y se entrega lo ya
 *   recibido, con el cursor en la última página buena: nada se pierde y no hay
 *   un ciclo apretado de reintentos; el siguiente intervalo sigue desde ahí.
 */
export const drainFeedAfterCursor = async <T extends { id: number }>(
  cursor: number | null,
  fetchPage: (cursor: number | null) => Promise<RfidFeedPage<T>>,
  { limit = RFID_FEED_CURSOR_LIMIT, maxPages = RFID_FEED_MAX_PAGES_PER_POLL } = {},
): Promise<{ cursor: number; fresh: T[]; pages: number }> => {
  let current = cursor;
  const fresh: T[] = [];
  let pages = 0;
  while (pages < maxPages) {
    let page: RfidFeedPage<T>;
    try {
      page = await fetchPage(current);
    } catch (error) {
      if (pages === 0) throw error;
      break;
    }
    pages += 1;
    const isStart = current === null;
    const next = advanceFeedCursor(current, page);
    fresh.push(...next.fresh);
    current = next.cursor;
    if (isStart || page.scans.length < limit) break;
  }
  return { cursor: current ?? 0, fresh, pages };
};

/**
 * Bandeja de lecturas nuevas de una captura con cursor. El sondeo deja aquí lo
 * que trajo (en orden) y la captura lo saca. No depende de que la lectura siga
 * encendida ni de la sesión vigente: un sondeo en vuelo cuando el operador
 * pausa (o pausa y reanuda) ya movió el cursor, así que lo que trae se entrega
 * igual; si no, esas piezas no volverían a pedirse nunca.
 */
export class ScanOutbox<T> {
  private items: T[] = [];

  push(items: readonly T[]): void {
    this.items.push(...items);
  }

  /** Todo lo pendiente, en el orden en que llegó; la bandeja queda vacía. */
  take(): T[] {
    const taken = this.items;
    this.items = [];
    return taken;
  }
}
