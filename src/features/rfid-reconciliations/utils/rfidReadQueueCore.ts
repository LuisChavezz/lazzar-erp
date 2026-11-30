import type { RfidReadBatchResult, RfidReconciliationReadLight } from "../interfaces/rfid-reconciliation.interface";
import {
  classifyBatchError,
  epcSendError,
  matchBatchResult,
  normalizeEpc,
  readCreatedFeedback,
  RFID_READ_BATCH_LIMIT,
  type RfidReadFeedback,
} from "./rfidReadResult";

/** Una lectura de la sesión, la más reciente primero. */
export interface RfidSessionRead extends RfidReadFeedback {
  key: number;
  code: string;
}

/** Una lectura que no quedó registrada, con su mensaje. Una por EPC. */
export interface RfidRejectedRead {
  /** EPC normalizado. */
  key: string;
  code: string;
  message: string;
}

/** Totales de la sesión por resultado (no se recortan como la lista de 50). */
export interface RfidReadTally {
  /** Solo altas confirmadas por el backend. */
  enviadas: number;
  /** De las enviadas, las que no sumaron a ningún renglón. */
  sinAsignar: number;
  /** Ya registradas según el backend, o ya leídas en esta sesión. */
  yaLeidas: number;
  /** Las de `rejected`: una por EPC. */
  rechazadas: number;
}

/**
 * - `idle`: nada por enviar.
 * - `sending`: una tanda en vuelo.
 * - `retrying`: la tanda falló por red, timeout o 5xx y se repite sola.
 * - `failed`: se agotaron los reintentos. La cola se conserva hasta que el
 *   usuario la reintente o la descarte.
 * - `stopped`: el encuadre ya no acepta lecturas; no se reanuda.
 */
export type RfidReadQueueStatus = "idle" | "sending" | "retrying" | "failed" | "stopped";

/** Lo que pinta la pantalla. Es un objeto nuevo en cada cambio y no se modifica. */
export interface RfidReadQueueSnapshot {
  status: RfidReadQueueStatus;
  /** Lecturas sin resultado: las que esperan más la tanda en curso. */
  pending: number;
  /** Por qué falló la tanda (`retrying`, `failed`) o se detuvo la cola (`stopped`). */
  error: string | null;
  /** Las últimas `SESSION_READS_LIMIT` lecturas de la sesión. */
  reads: readonly RfidSessionRead[];
  tally: RfidReadTally;
  /** Todas las que no quedaron registradas, la más reciente primero. */
  rejected: readonly RfidRejectedRead[];
  /** Lo que creó esta sesión, en el orden en que se creó. */
  created: readonly RfidReconciliationReadLight[];
  /** Cuántos envíos han terminado, bien o mal: cada uno pudo guardar lecturas. */
  posts: number;
}

/** Cuántas lecturas de la sesión se muestran. */
export const SESSION_READS_LIMIT = 50;

/** Espera antes de cada reintento de la misma tanda (red, timeout o 5xx). */
export const RFID_READ_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000, 9_000];

export interface RfidReadQueueDeps {
  /** El `POST .../lecturas/` con `{epcs}`. Refresca el detalle al terminar, bien o mal. */
  send: (epcs: string[]) => Promise<RfidReadBatchResult>;
  /** La cola se detuvo (`400 estatus`, `404`, `403`): mensaje del backend. */
  onStop: (message: string) => void;
  /** Relee el listado de encuadres. Nunca con un envío en vuelo. */
  refreshList: () => void;
  /** Terminó un envío que seguía en vuelo al cerrar: hay que releer las lecturas. */
  onSettledAfterClose: () => void;
  /** `setTimeout` (las pruebas pasan otro). Devuelve cómo cancelarlo. */
  schedule?: (run: () => void, ms: number) => () => void;
}

interface QueuedRead {
  key: number;
  code: string;
}

const scheduleTimeout = (run: () => void, ms: number) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

const EMPTY_SNAPSHOT: RfidReadQueueSnapshot = {
  status: "idle",
  pending: 0,
  error: null,
  reads: [],
  tally: { enviadas: 0, sinAsignar: 0, yaLeidas: 0, rechazadas: 0 },
  rejected: [],
  created: [],
  posts: 0,
};

/**
 * Cola de lecturas de un encuadre, sin React (la envuelve `useRfidReadQueue`):
 * manda los EPC por TANDAS de hasta 200, en el orden en que llegaron y con una
 * sola tanda en vuelo (EC-999). En paralelo se formarían por el mismo candado
 * del backend.
 *
 * - `enqueue` solo acumula. `flush`, al terminar cada entrega de la antena
 *   (`onBatchEnd`), manda: si `enqueue` enviara, la primera tanda llevaría una
 *   pieza. Lo que llega durante un envío espera a la siguiente tanda.
 * - Los repetidos los decide el backend. Aquí solo se omite lo que esta sesión
 *   ya mandó o tiene por mandar.
 * - Los errores de una tanda, en `classifyBatchError`. Con red, timeout o 5xx se
 *   repite LA MISMA tanda (1, 3 y 9 s); si sigue fallando, la cola se conserva
 *   (`failed`) hasta `retry` o `discard`.
 * - Lo que no quedó registrado sale de lo ya mandado, así que se puede volver a
 *   leer tras Pausar → Iniciar (p. ej. si se cancela el otro encuadre que tenía
 *   la pieza). Si entonces se registra, sale de `rejected`.
 * - La pantalla recibe UN aviso (`subscribe`) por entrega de la antena y uno
 *   por cada tanda que termina.
 * - Al cerrar (`dispose`) lo que no se ha mandado se descarta y el envío en
 *   vuelo termina: entonces, y no antes, se releen las lecturas y el listado.
 */
export class RfidReadQueueCore {
  private waiting: QueuedRead[] = [];
  /** Tanda en curso: en vuelo, esperando su reintento o fallida. */
  private batch: QueuedRead[] | null = null;
  private posting = false;
  /** La tanda en curso ya falló por red, timeout o 5xx: pudo haberse guardado. */
  private uncertain = false;
  /** Reintentos automáticos que ya usó la tanda en curso. */
  private autoRetries = 0;
  private cancelRetry: (() => void) | null = null;
  private status: RfidReadQueueStatus = "idle";
  private error: string | null = null;

  private readonly sent = new Set<string>();
  private reads: RfidSessionRead[] = [];
  private enviadas = 0;
  private sinAsignar = 0;
  private yaLeidas = 0;
  private readonly rejected = new Map<string, RfidRejectedRead>();
  private created: RfidReconciliationReadLight[] = [];
  private posts = 0;

  private seq = 0;
  private dirty = false;
  private disposed = false;
  private listRefreshDue = false;
  private snapshot = EMPTY_SNAPSHOT;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: RfidReadQueueDeps) {}

  // ── Para `useSyncExternalStore` ──

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): RfidReadQueueSnapshot => this.snapshot;

  // ── Entrada ──

  /** Acumula el EPC de una etiqueta, tal como lo entregó la antena. No envía (ver `flush`). */
  readonly enqueue = (code: string): void => {
    if (this.status === "stopped" || this.disposed) return;
    this.seq += 1;
    this.dirty = true;
    const read: QueuedRead = { key: this.seq, code };
    const invalid = epcSendError(code);
    if (invalid !== null) {
      this.reject(read, invalid);
      this.addRead({ ...read, tone: "error", title: "No registrada", detail: invalid });
      return;
    }
    const epc = normalizeEpc(code);
    if (this.sent.has(epc)) {
      this.yaLeidas += 1;
      this.addRead({ ...read, tone: "warn", title: "Ya leída", detail: "Ya se leyó en esta sesión" });
      return;
    }
    this.sent.add(epc);
    this.waiting.push(read);
    this.addRead({ ...read, tone: "pending", title: "Por enviar…" });
  };

  /** Terminó una entrega de la antena: manda lo acumulado si no hay otra tanda en curso. */
  readonly flush = (): void => {
    if (this.disposed) return;
    this.sendNext();
    if (this.dirty) this.publish();
  };

  /** "Reintentar": la misma tanda otra vez, con sus tres reintentos. */
  readonly retry = (): void => {
    if (this.status !== "failed" || this.batch === null || this.disposed) return;
    this.autoRetries = 0;
    this.status = "sending";
    this.error = null;
    void this.post(this.batch);
    this.publish();
  };

  /** "Descartar" (ya confirmado): nada de lo que quedó por enviar se vuelve a mandar. */
  readonly discard = (): void => {
    if (this.status !== "failed" || this.disposed) return;
    this.rejectPending("Descartada.");
    this.status = "idle";
    this.error = null;
    this.publish();
    this.runListRefresh();
  };

  /** Relee el listado: ya, o cuando termine lo que está por enviarse. */
  readonly requestListRefresh = (): void => {
    this.listRefreshDue = true;
    this.runListRefresh();
  };

  // ── Ciclo de vida ──

  /** El detalle se abrió (otra vez, en el doble montaje de StrictMode). */
  activate(): void {
    this.disposed = false;
  }

  /** El detalle se cerró: lo que no se ha mandado se descarta. El envío en vuelo termina. */
  dispose(): void {
    this.disposed = true;
    this.cancelRetry?.();
    this.cancelRetry = null;
    this.waiting = [];
    if (!this.posting) this.batch = null;
    this.runListRefresh();
  }

  // ── Envío ──

  private get pending(): number {
    return this.waiting.length + (this.batch?.length ?? 0);
  }

  /** Toma la siguiente tanda si no hay una en curso. No publica: lo hace quien llama. */
  private sendNext(): void {
    if (this.batch !== null || this.disposed || this.status === "stopped" || this.waiting.length === 0) return;
    this.startBatch(this.waiting.splice(0, RFID_READ_BATCH_LIMIT));
  }

  private startBatch(batch: QueuedRead[]): void {
    this.batch = batch;
    this.uncertain = false;
    this.autoRetries = 0;
    this.status = "sending";
    this.error = null;
    void this.post(batch);
  }

  private async post(batch: QueuedRead[]): Promise<void> {
    this.posting = true;
    let apply: () => void;
    try {
      const result = await this.deps.send(batch.map((read) => read.code));
      const items = matchBatchResult(batch.map((read) => read.code), result);
      apply = () => this.applyResult(batch, items);
    } catch (error) {
      apply = () => this.applyError(batch, error);
    }
    this.posting = false;
    this.posts += 1;

    if (this.disposed) {
      // Cerrado a media tanda: ya no hay pantalla ni se reintenta, pero pudo guardarse.
      this.batch = null;
      this.deps.onSettledAfterClose();
      this.listRefreshDue = true;
      this.runListRefresh();
      return;
    }
    apply();
    this.publish();
    this.runListRefresh();
  }

  private applyResult(batch: readonly QueuedRead[], items: ReturnType<typeof matchBatchResult>): void {
    const feedback = new Map<number, RfidReadFeedback>();
    const created: RfidReconciliationReadLight[] = [];
    batch.forEach((read, index) => {
      const item = items[index];
      switch (item.kind) {
        case "creada": {
          // La forma canónica que guardó el backend también cuenta como mandada.
          const canonical = normalizeEpc(item.read.codigo_tag);
          this.sent.add(canonical);
          this.rejected.delete(canonical);
          this.rejected.delete(normalizeEpc(read.code));
          created.push(item.read);
          const shown = readCreatedFeedback(item.read);
          this.enviadas += 1;
          if (shown.tone !== "ok") this.sinAsignar += 1;
          feedback.set(read.key, shown);
          return;
        }
        case "ya-registrada":
          this.rejected.delete(normalizeEpc(read.code));
          this.yaLeidas += 1;
          feedback.set(read.key, { tone: "warn", title: "Ya registrada", detail: item.message });
          return;
        case "rechazada":
          this.reject(read, item.message);
          feedback.set(read.key, { tone: "error", title: "No registrada", detail: item.message });
      }
    });
    this.updateReads(feedback);
    if (created.length > 0) this.created = [...this.created, ...created];
    this.finishBatch();
  }

  private applyError(batch: QueuedRead[], error: unknown): void {
    const classified = classifyBatchError(error, batch.length);
    switch (classified.kind) {
      case "stop":
        this.rejectPending(classified.message);
        this.status = "stopped";
        this.error = classified.message;
        this.listRefreshDue = true;
        this.deps.onStop(classified.message);
        return;
      case "invalid-items": {
        const rest: QueuedRead[] = [];
        const feedback = new Map<number, RfidReadFeedback>();
        batch.forEach((read, index) => {
          const message = classified.items.get(index);
          if (message === undefined) {
            rest.push(read);
            return;
          }
          this.reject(read, message);
          feedback.set(read.key, { tone: "error", title: "No registrada", detail: message });
        });
        this.updateReads(feedback);
        // Cada vuelta quita al menos una pieza: no se cicla.
        if (rest.length > 0) this.startBatch(rest);
        else this.finishBatch();
        return;
      }
      case "retry": {
        this.uncertain = true;
        this.error = classified.message;
        const delay = RFID_READ_RETRY_DELAYS_MS[this.autoRetries];
        if (delay === undefined) {
          this.status = "failed";
          return;
        }
        this.autoRetries += 1;
        this.status = "retrying";
        this.cancelRetry = (this.deps.schedule ?? scheduleTimeout)(() => {
          this.cancelRetry = null;
          void this.post(batch);
        }, delay);
        return;
      }
      case "rejected": {
        const feedback = new Map<number, RfidReadFeedback>();
        // Si un intento anterior falló por red, pudo guardarse (como en `rejectPending`).
        const title = this.uncertain ? "Sin confirmar" : "No registrada";
        for (const read of batch) {
          this.reject(read, this.uncertain ? `${title}: ${classified.message}` : classified.message);
          feedback.set(read.key, { tone: "error", title, detail: classified.message });
        }
        this.updateReads(feedback);
        this.finishBatch();
      }
    }
  }

  private finishBatch(): void {
    this.batch = null;
    this.status = "idle";
    this.error = null;
    this.sendNext();
  }

  /**
   * Nada de lo pendiente se manda. La tanda en curso que ya falló por red pudo
   * haberse guardado: de esa no se afirma que no se envió.
   */
  private rejectPending(reason: string): void {
    const feedback = new Map<number, RfidReadFeedback>();
    const drop = (read: QueuedRead, title: string) => {
      this.reject(read, `${title}: ${reason}`);
      feedback.set(read.key, { tone: "error", title, detail: reason });
    };
    for (const read of this.batch ?? []) drop(read, this.uncertain ? "Sin confirmar" : "No se envió");
    for (const read of this.waiting) drop(read, "No se envió");
    this.batch = null;
    this.waiting = [];
    this.updateReads(feedback);
  }

  // ── Estado de la sesión ──

  private reject(read: QueuedRead, message: string): void {
    const key = normalizeEpc(read.code);
    // Se puede volver a leer.
    this.sent.delete(key);
    // Al final: es la más reciente, y cada EPC sale una sola vez.
    this.rejected.delete(key);
    this.rejected.set(key, { key, code: read.code.trim() || "(vacío)", message });
  }

  private addRead(read: RfidSessionRead): void {
    this.reads = [read, ...this.reads].slice(0, SESSION_READS_LIMIT);
  }

  private updateReads(feedback: ReadonlyMap<number, RfidReadFeedback>): void {
    this.reads = this.reads.map((read) => {
      const next = feedback.get(read.key);
      return next ? { key: read.key, code: read.code, ...next } : read;
    });
  }

  private runListRefresh(): void {
    if (!this.listRefreshDue || this.posting || (!this.disposed && this.pending > 0)) return;
    this.listRefreshDue = false;
    this.deps.refreshList();
  }

  private publish(): void {
    this.dirty = false;
    this.snapshot = {
      status: this.status,
      pending: this.pending,
      error: this.error,
      reads: this.reads,
      tally: {
        enviadas: this.enviadas,
        sinAsignar: this.sinAsignar,
        yaLeidas: this.yaLeidas,
        rechazadas: this.rejected.size,
      },
      rejected: [...this.rejected.values()].reverse(),
      created: this.created,
      posts: this.posts,
    };
    this.listeners.forEach((listener) => listener());
  }
}
