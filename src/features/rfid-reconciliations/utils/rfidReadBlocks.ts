import type {
  RfidReconciliationRead,
  RfidReconciliationReadLight,
  RfidReconciliationReadsPage,
} from "../interfaces/rfid-reconciliation.interface";

/** Lecturas por bloque. */
export const RFID_READS_BLOCK_SIZE = 100;

/** `GET {id}/lecturas/` de un encuadre, siempre con `limit`. */
export type FetchReadsPage = (range: { offset: number; limit: number }) => Promise<RfidReconciliationReadsPage>;

/** Bloque de lecturas: las posiciones `[start, start + rows.length)` del endpoint, por `id` ascendente. */
export interface RfidReadsBlock {
  start: number;
  rows: RfidReconciliationRead[];
}

/** El bloque que termina justo antes de la posición `end` (`end` > 0). */
const blockBefore = (end: number) => {
  const offset = Math.max(0, end - RFID_READS_BLOCK_SIZE);
  return { offset, limit: end - offset };
};

/**
 * El bloque de las lecturas MÁS RECIENTES. El endpoint solo ordena por `id`
 * ascendente, así que el `offset` se cuenta desde el final.
 *
 * `expected` es cuántas lecturas debería haber (`total_leido`): si acierta,
 * basta una petición. Si no, el `count` de esa respuesta queda como ancla fija
 * y se pide el último bloque con él. Lo que se lea después queda más allá del
 * ancla, así que no mueve este bloque ni los anteriores.
 */
export const loadLatestReads = async (fetchPage: FetchReadsPage, expected: number): Promise<RfidReadsBlock> => {
  const offset = Math.max(0, Math.trunc(expected) - RFID_READS_BLOCK_SIZE);
  const page = await fetchPage({ offset, limit: RFID_READS_BLOCK_SIZE });
  const anchor = page.count;
  // Sin lecturas no hay otro bloque que pedir (sería `limit=0`, un 400).
  if (anchor === 0) return { start: 0, rows: [] };
  const reachesEnd = offset + page.results.length === anchor;
  if (reachesEnd && page.results.length > 0) return { start: offset, rows: page.results };
  return loadReadsBefore(fetchPage, anchor);
};

/** El bloque anterior a la posición `end`: contiguo, sin traslapes ni huecos. */
export const loadReadsBefore = async (fetchPage: FetchReadsPage, end: number): Promise<RfidReadsBlock> => {
  const range = blockBefore(end);
  const page = await fetchPage(range);
  return { start: range.offset, rows: page.results };
};

/** Dónde termina el bloque que sigue ("Cargar más"), o `undefined` si ya están todas. */
export const nextReadsEnd = (block: RfidReadsBlock): number | undefined => (block.start > 0 ? block.start : undefined);

/**
 * Lecturas en pantalla, la más reciente primero: arriba las que creó esta
 * sesión (`created`) y debajo los bloques cargados (`blocks`, del más reciente
 * al más viejo).
 *
 * De `created` solo entra lo posterior a la lectura más reciente de los
 * bloques. Lo demás ya está en ellos o en uno que falta cargar, y adelantarlo
 * dejaría huecos. Así, al releer desde el final, `created` se acomoda solo.
 */
export const mergeReads = (
  blocks: readonly RfidReadsBlock[],
  created: readonly RfidReconciliationReadLight[],
): RfidReconciliationReadLight[] => {
  const newest = blocks[0]?.rows.at(-1)?.id ?? 0;
  const rows = new Map<number, RfidReconciliationReadLight>();
  const recent = created.filter((read) => read.id > newest).sort((a, b) => b.id - a.id);
  for (const read of recent) rows.set(read.id, read);
  for (const block of blocks) {
    for (let i = block.rows.length - 1; i >= 0; i -= 1) rows.set(block.rows[i].id, block.rows[i]);
  }
  return [...rows.values()];
};
