"use client";

import { useEffect, useRef } from "react";
import { CloseIcon, LoadingSpinnerIcon, SearchIcon } from "@/src/components/Icons";
import {
  DIGITAL_STOCK_SEARCH_MAX_WORDS,
  DIGITAL_STOCK_SEARCH_MIN_LENGTH,
  digitalStockSearchNormalize,
  exceedsDigitalStockSearchWords,
} from "../constants/digitalStockTable";

interface DigitalStockSearchBarProps {
  /** Lo que el usuario lleva tecleado (aún sin confirmar). */
  value: string;
  /** La búsqueda ya confirmada en la URL. */
  committedValue: string;
  /** `"now"` confirma sin esperar la pausa (Enter, limpiar). */
  onChange: (value: string, mode?: "debounced" | "now") => void;
  /** Llega una consulta con criterios nuevos. */
  isFetching: boolean;
  /** Resultados de la búsqueda confirmada; `undefined` hasta la primera respuesta. */
  total: number | undefined;
  /** Qué cuenta `total`: productos en la vista por producto, SKUs en la otra. */
  unit: "producto" | "sku";
}

const UNIT_LABEL = {
  producto: ["producto encontrado", "productos encontrados"],
  sku: ["SKU encontrado", "SKUs encontrados"],
} as const;

/**
 * Buscador principal del stock digital: grande y al frente, porque es lo primero
 * que hace un vendedor. No consulta por cada tecla: espera una pausa
 * (`DIGITAL_STOCK_SEARCH_DEBOUNCE_MS`), no busca con menos de
 * `DIGITAL_STOCK_SEARCH_MIN_LENGTH` letras y la consulta vieja se cancela al
 * llegar una nueva. "/" lo enfoca desde cualquier parte de la pantalla.
 */
export function DigitalStockSearchBar({
  value,
  committedValue,
  onChange,
  isFetching,
  total,
  unit,
}: DigitalStockSearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const trimmed = value.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < DIGITAL_STOCK_SEARCH_MIN_LENGTH;
  // Contra lo que se MANDA (sin las palabras de más), no contra lo tecleado.
  const isWaiting = !tooShort && digitalStockSearchNormalize(trimmed) !== committedValue;
  const tooManyWords = exceedsDigitalStockSearchWords(trimmed);
  const isSearching = isWaiting || (isFetching && committedValue !== "");

  let hint: string;
  if (tooShort) hint = `Escribe al menos ${DIGITAL_STOCK_SEARCH_MIN_LENGTH} letras para buscar.`;
  else if (tooManyWords) hint = `Se buscan solo las primeras ${DIGITAL_STOCK_SEARCH_MAX_WORDS} palabras.`;
  else if (isSearching) hint = "Buscando…";
  else if (committedValue && total !== undefined)
    hint = `${total.toLocaleString("es-MX")} ${UNIT_LABEL[unit][total === 1 ? 0 : 1]} para "${committedValue}".`;
  else hint = "Busca por código, producto o color, con las palabras en cualquier orden. Presiona / para buscar desde cualquier parte.";

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <SearchIcon
          aria-hidden="true"
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 dark:text-slate-400"
        />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") onChange(value, "now");
            if (event.key === "Escape" && value) {
              event.preventDefault();
              onChange("", "now");
            }
          }}
          placeholder="Ej. blusa marino, pantalon cargo, A00037…"
          aria-label="Buscar en el stock digital por código, producto o color"
          aria-describedby="digital-stock-search-hint"
          autoComplete="off"
          spellCheck={false}
          className="w-full h-12 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-900 pl-12 pr-24 text-base text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 transition-colors hover:border-brand-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 focus:border-brand-500 [&::-webkit-search-cancel-button]:hidden"
        />
        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
          {isSearching && (
            <LoadingSpinnerIcon aria-hidden="true" className="w-4 h-4 animate-spin text-slate-500 dark:text-slate-400" />
          )}
          {value ? (
            <button
              type="button"
              onClick={() => {
                onChange("", "now");
                inputRef.current?.focus();
              }}
              aria-label="Limpiar búsqueda"
              className="grid place-items-center w-7 h-7 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10 hover:text-slate-700 dark:hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50 cursor-pointer"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-flex items-center rounded-md border border-slate-200 dark:border-white/10 px-1.5 py-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              /
            </kbd>
          )}
        </div>
      </div>
      <p
        id="digital-stock-search-hint"
        aria-live="polite"
        className={`px-1 text-xs ${tooShort || tooManyWords ? "text-amber-700 dark:text-amber-400" : "text-slate-500 dark:text-slate-400"}`}
      >
        {hint}
      </p>
    </div>
  );
}
