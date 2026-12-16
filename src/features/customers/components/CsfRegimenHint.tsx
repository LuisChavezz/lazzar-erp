"use client";

import {
  CSF_REGIMEN_UNRECOGNIZED,
  csfRegimenHintMessage,
  type CsfRegimenOption,
  type CsfRegimenOutcome,
} from "../utils/applyCustomerCsf";

interface CsfRegimenHintProps {
  outcome: CsfRegimenOutcome | null;
  /** Régimen seleccionado ahora en el formulario. */
  selectedId: number;
  onPick: (id: number) => void;
}

const optionLabel = ({ regimen }: CsfRegimenOption) =>
  regimen.codigo ? `${regimen.codigo} - ${regimen.descripcion}` : regimen.descripcion;

/**
 * Sugerencia de régimen de la última constancia, bajo el select de régimen
 * (EC-1113). Es solo una sugerencia: el select sigue con todo el catálogo. Con
 * varios regímenes vigentes el usuario elige uno aquí; uno que el backend no
 * reconoció (`id: null`: fuera del catálogo, coincidencia parcial u otro tipo
 * de persona, sin decir cuál) se muestra deshabilitado con un motivo neutro. Si la constancia dejó el
 * régimen seleccionado no pinta nada (ya figura en "Campos actualizados").
 */
export function CsfRegimenHint({ outcome, selectedId, onPick }: CsfRegimenHintProps) {
  const message = csfRegimenHintMessage(outcome, selectedId);
  if (!outcome || outcome.kind === "preselected" || !message) return null;

  return (
    <div className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-500/30 dark:bg-amber-500/10">
      <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{message}</p>
      {outcome.options.length > 0 ? (
        <ul className="space-y-1">
          {outcome.options.map((option, index) => {
            const id = option.regimen.id;
            const isSelected = option.selectable && id === selectedId;
            return (
              <li key={`${id ?? "sin-id"}-${index}`}>
                <button
                  type="button"
                  disabled={!option.selectable}
                  aria-pressed={option.selectable ? isSelected : undefined}
                  title={option.selectable ? undefined : CSF_REGIMEN_UNRECOGNIZED}
                  onClick={() => {
                    if (option.selectable && id !== null) onPick(id);
                  }}
                  className={`w-full rounded-md border px-2 py-1 text-left text-xs transition-colors ${
                    isSelected
                      ? "border-emerald-400 bg-white font-semibold text-emerald-800 dark:border-emerald-500/60 dark:bg-black/20 dark:text-emerald-300"
                      : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-700 dark:bg-black/20 dark:text-slate-200"
                  } disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-300`}
                >
                  {optionLabel(option)}
                  {isSelected ? " (seleccionado)" : null}
                  {option.selectable ? null : (
                    <span className="block text-[11px] font-normal text-slate-500 dark:text-slate-400">
                      {CSF_REGIMEN_UNRECOGNIZED}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
