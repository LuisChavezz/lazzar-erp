"use client";

import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortDateTime } from "@/src/utils/formatDate";
import { rfidReconciliationLabel } from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import type { RfidReconciliationRow } from "@/src/features/rfid-reconciliations/interfaces/rfid-reconciliation.interface";
import type { ReconciliationChoice } from "../utils/receiptReconciliationLink";

interface ReceiptReconciliationOfferProps {
  enabled: boolean;
  offers: readonly RfidReconciliationRow[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => unknown;
  linked: RfidReconciliationRow | null;
  choice: ReconciliationChoice;
  /** El encuadre elegido (o el de entrada) ya no se ofrece. */
  chosenUnavailable: boolean;
  /** Rechazo del backend al ligarlo. */
  error: string | null;
  /** El encuadre de entrada no se pudo ligar desde el principio (otro almacén). */
  entryNotice: string | null;
  /** El encuadre de entrada va ligado aunque la búsqueda falló: su nombre. */
  linkedWithoutOfferLabel?: string | null;
  onSelect: (id: number | null) => void;
  disabled?: boolean;
}

const cardClass = (active: boolean) =>
  `rounded-xl border px-3 py-2.5 text-left transition cursor-pointer active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${
    active
      ? "border-sky-500 bg-sky-50 dark:bg-sky-500/10 ring-1 ring-sky-500"
      : "border-slate-200 dark:border-white/10 hover:border-sky-400 bg-white dark:bg-zinc-900"
  }`;

/**
 * Encuadre RFID aceptado con que se recibe (EC-985). Aparece cuando la OC u OP
 * elegida tiene encuadres ACEPTADOS sin recepción en el almacén elegido: uno
 * entra ligado solo; con varios se elige. "Recibir sin encuadre" lo quita. No
 * toca las cantidades: solo liga el conteo a la recepción.
 */
export function ReceiptReconciliationOffer({
  enabled,
  offers,
  isLoading,
  isError,
  onRetry,
  linked,
  choice,
  chosenUnavailable,
  error,
  entryNotice,
  linkedWithoutOfferLabel = null,
  onSelect,
  disabled = false,
}: ReceiptReconciliationOfferProps) {
  const notices = [
    entryNotice,
    error && `${error} La recepción no se registró y el encuadre se quitó: vuelve a registrarla sin él o con otro.`,
    chosenUnavailable && !error ? "El encuadre elegido ya no está disponible para ligar (se aceptó en otra recepción o se canceló)." : null,
  ].filter((n): n is string => !!n);

  if (!enabled) {
    return notices.length > 0 ? <ReconciliationNotices notices={notices} /> : null;
  }
  if (isLoading) {
    return (
      <p role="status" className="mb-8 px-2 text-xs text-slate-500 dark:text-slate-400">
        Buscando encuadres RFID aceptados…
      </p>
    );
  }
  if (isError) {
    return (
      <div role="alert" className="mb-8 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
        {linkedWithoutOfferLabel ? (
          // El de entrada sigue ligado: la búsqueda solo ofrecía otros.
          <span>
            No se pudieron buscar otros encuadres RFID. La recepción se registra ligada al{" "}
            <b className="font-mono">{linkedWithoutOfferLabel.replace(/^Encuadre/, "encuadre")}</b>.
          </span>
        ) : (
          <span>No se pudieron buscar encuadres RFID para esta orden. Puedes registrar la recepción sin encuadre.</span>
        )}
        <button type="button" onClick={() => void onRetry()} className="font-semibold underline cursor-pointer">
          Reintentar
        </button>
        {linkedWithoutOfferLabel && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSelect(null)}
            className="font-semibold underline cursor-pointer disabled:cursor-not-allowed"
          >
            Recibir sin encuadre
          </button>
        )}
      </div>
    );
  }
  if (offers.length === 0) {
    return notices.length > 0 ? <ReconciliationNotices notices={notices} /> : null;
  }

  const selectedId = linked?.id ?? (choice === null ? null : undefined);
  return (
    <section
      aria-label="Encuadre RFID"
      className="mb-8 rounded-3xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-500/5 px-6 py-5 space-y-3"
    >
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          {offers.length === 1
            ? "Hay un encuadre aceptado para esta orden"
            : `Hay ${offers.length} encuadres aceptados para esta orden`}
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {linked
            ? "La recepción queda ligada a este conteo. Las cantidades las capturas tú."
            : offers.length > 1 && choice === undefined
              ? "Elige con cuál se recibe, o recibe sin encuadre."
              : "Puedes ligar el conteo a esta recepción. Las cantidades las capturas tú."}
        </p>
      </div>
      {notices.length > 0 && <ReconciliationNotices notices={notices} inline />}
      <div role="radiogroup" aria-label="Encuadre RFID de la recepción" className="grid gap-2 sm:grid-cols-2">
        {offers.map((offer) => {
          const active = selectedId === offer.id;
          return (
            <button
              key={offer.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onSelect(offer.id)}
              className={cardClass(active)}
            >
              <span className={`block font-mono text-sm font-semibold ${active ? "text-sky-700 dark:text-sky-300" : "text-slate-800 dark:text-slate-100"}`}>
                {rfidReconciliationLabel(offer)}
              </span>
              <span className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>Aceptado {formatShortDateTime(offer.fecha_aceptacion)}</span>
                <span>Leído {formatExactQuantityValue(offer.total_leido)}</span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={selectedId === null}
          disabled={disabled}
          onClick={() => onSelect(null)}
          className={cardClass(selectedId === null)}
        >
          <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">Recibir sin encuadre</span>
          <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
            El encuadre sigue aceptado para otra recepción.
          </span>
        </button>
      </div>
    </section>
  );
}

function ReconciliationNotices({ notices, inline = false }: { notices: readonly string[]; inline?: boolean }) {
  return (
    <div role="alert" className={`${inline ? "" : "mb-8 "}space-y-1 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-4 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300`}>
      {notices.map((notice) => (
        <p key={notice}>{notice}</p>
      ))}
    </div>
  );
}
