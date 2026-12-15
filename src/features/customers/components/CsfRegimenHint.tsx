"use client";

import type { CsfRegimenOption, CsfRegimenOutcome } from "../utils/applyCustomerCsf";

interface CsfRegimenHintProps {
  outcome: CsfRegimenOutcome | null;
  /** Régimen seleccionado ahora en el formulario. */
  selectedId: number;
  onPick: (id: number) => void;
}

const NOT_IN_CATALOG = "No está en el catálogo del ERP";

const optionLabel = ({ regimen }: CsfRegimenOption) =>
  regimen.codigo ? `${regimen.codigo} - ${regimen.descripcion}` : regimen.descripcion;

/**
 * Sugerencia de régimen de la última constancia, bajo el select de régimen
 * (EC-1113). Es solo una sugerencia: el select sigue con todo el catálogo. Con
 * varios regímenes vigentes el usuario elige uno aquí; uno que no está en el
 * catálogo se muestra deshabilitado con el motivo. Si la constancia dejó el
 * régimen seleccionado no pinta nada (ya figura en "Campos actualizados").
 */
export function CsfRegimenHint({ outcome, selectedId, onPick }: CsfRegimenHintProps) {
  if (!outcome || outcome.kind === "preselected") return null;

  const message =
    outcome.kind === "choose"
      ? `La constancia trae ${outcome.options.length} regímenes vigentes: elige uno.`
      : outcome.options.length > 0
        ? "Ningún régimen vigente de la constancia está en el catálogo del ERP: elígelo en la lista."
        : "La constancia no trae un régimen vigente: elígelo en la lista.";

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
                  title={option.selectable ? undefined : NOT_IN_CATALOG}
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
                      {NOT_IN_CATALOG}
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
