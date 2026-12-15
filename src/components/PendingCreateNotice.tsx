import { Button } from "./Button";
import {
  pendingCreateNoticeText,
  type PendingCreateDocument,
} from "@/src/utils/pendingCreateOutcome";

interface PendingCreateNoticeProps {
  /** Para `aria-describedby` de los botones que bloquea. */
  id: string;
  documento: PendingCreateDocument;
  isRetrying: boolean;
  /** Lo que respondió el último reenvío sin resolver nada (otro corte, un `409`). */
  lastAttempt: string | null;
  /** Tras varios 5xx seguidos: qué revisar si el error persiste. */
  hint?: string | null;
  /**
   * Qué se envió, cuando el formulario ya no lo muestra (se cerró y se volvió a
   * abrir): lo que «Reintentar envío» va a mandar.
   */
  summary?: string | null;
  onRetry: () => void;
}

/**
 * Por qué no se puede registrar otro documento mientras un alta sigue sin
 * respuesta, y "Reintentar envío" para resolverla sin duplicarla (ver
 * `usePendingCreate`, EC-1030).
 */
export function PendingCreateNotice({ id, documento, isRetrying, lastAttempt, hint, summary, onRetry }: PendingCreateNoticeProps) {
  return (
    <div
      className="flex flex-wrap items-center justify-end gap-3 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3"
      aria-busy={isRetrying}
    >
      <div id={id} role="alert" className="flex-1 min-w-60 text-sm text-amber-800 dark:text-amber-300">
        <p className="font-medium">{pendingCreateNoticeText(documento)}</p>
        {summary && <p className="mt-1 text-xs">Envío pendiente: {summary}</p>}
        {lastAttempt && <p className="mt-1 text-xs">{lastAttempt}</p>}
        {hint && <p className="mt-1 text-xs font-medium">{hint}</p>}
      </div>
      <Button type="button" variant="secondary" onClick={onRetry} disabled={isRetrying}>
        {isRetrying ? "Reintentando…" : "Reintentar envío"}
      </Button>
    </div>
  );
}
