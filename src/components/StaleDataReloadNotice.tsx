import { InfoIcon } from "@/src/components/Icons";
import type { StaleDataReloadState } from "@/src/utils/staleDataReload";

interface StaleDataReloadNoticeProps {
  /** Estado de `useStaleDataReload`; en `"idle"` no se pinta nada. */
  state: StaleDataReloadState;
  /** Texto de cada estado: cada formulario dice qué cambió. */
  copy: Record<Exclude<StaleDataReloadState, "idle">, string>;
  /** "Reintentar" cuando la recarga falló. */
  onRetry: () => void;
  /** Descarta el aviso una vez actualizado. */
  onDismiss: () => void;
}

/**
 * Aviso ámbar (no fatal) de un rechazo por datos viejos y su recarga: el de
 * empaque, compartido con surtido, envío y factura. "Reintentar" solo si la
 * recarga falló; la ✕ solo cuando ya se actualizó.
 */
export function StaleDataReloadNotice({ state, copy, onRetry, onDismiss }: StaleDataReloadNoticeProps) {
  if (state === "idle") return null;
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800/60 dark:bg-amber-900/20 px-4 py-3"
    >
      <InfoIcon className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
      <p className="min-w-0 flex-1 text-sm text-amber-800 dark:text-amber-200">{copy[state]}</p>
      {state === "failed" && (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-lg px-2 py-1 text-sm font-semibold text-amber-800 dark:text-amber-200 underline hover:bg-amber-100 dark:hover:bg-amber-500/10 cursor-pointer"
        >
          Reintentar
        </button>
      )}
      {state === "updated" && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Descartar aviso"
          className="shrink-0 p-1 rounded-lg text-amber-500 hover:bg-amber-100 dark:hover:bg-amber-500/10 transition-colors cursor-pointer"
        >
          ×
        </button>
      )}
    </div>
  );
}
