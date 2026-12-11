"use client";

import { PlusIcon } from "./Icons";
import { quantityIssue, readQuantityInput } from "../utils/quantityInput";

/**
 * Selector de cantidad decimal con TECHO (`max`) — extraído de las copias
 * casi idénticas que picking (`PickingTallaQuantityInput`, surtido por talla)
 * y packing (`PackingLineQuantityInput`, empaque por línea) mantenían por
 * separado. No se generaliza a partir de `QuantitySelector` (el stepper
 * compartido genérico): aquel es entero, sin techo, pensado para cantidades
 * de captura libre (p. ej. número de piezas de una orden) — este necesita
 * DECIMALES (hasta `decimalPlaces`, 4 por contrato en ambos consumidores
 * actuales) y un TECHO por línea (`max = lo pendiente`, para no exceder lo
 * disponible ni provocar un 400 del backend). El valor viaja como string
 * ("" = "no capturar esta línea en este envío").
 *
 * Lo tecleado por encima del techo NO se ajusta (EC-1087), y con
 * `decimalPlaces={0}` un punto o una coma NO se descartan ("1.5" ya no termina
 * en 15): en ambos casos el valor inválido llega TAL CUAL al consumidor, queda
 * a la vista marcado con su aviso, y quien captura bloquea continuar mientras
 * alguna línea tenga un problema (`quantityIssue`, la misma regla en los dos
 * lados). Los botones − y + sí se quedan dentro del rango. Una línea sin pendiente (`max <= 0`) se muestra
 * deshabilitada en lugar de ocultarse.
 */
interface DecimalQuantityInputProps {
  value: string;
  /** Techo del input — lo pendiente real de la línea (nombre del campo de origen varía por consumidor). */
  max: number;
  disabled?: boolean;
  onChange: (next: string) => void;
  label?: string;
  /**
   * Decimales aceptados (`decimal_places` del backend). Con `0` el campo es de
   * piezas enteras: un punto o una coma se rechazan con aviso.
   */
  decimalPlaces?: number;
}

export function DecimalQuantityInput({
  value,
  max,
  disabled = false,
  onChange,
  label = "Cantidad",
  decimalPlaces = 4,
}: DecimalQuantityInputProps) {
  const isDisabled = disabled || max <= 0;
  const current = Number.parseFloat(value) || 0;
  // Aviso derivado del valor: sigue a la vista mientras el valor sea inválido,
  // también si el techo baja después (un refetch).
  const message = quantityIssue(value, { decimalPlaces, max });

  const emit = (next: number) => {
    // `toFixed` antes de `String`: sumar/restar 1 sobre un decimal arrastra
    // ruido binario (`1.1 - 1` → 0.10000000000000009), que sin recortar se
    // escribiría tal cual en el input mientras el envío sí lo redondea a
    // `decimalPlaces` — lo MOSTRADO dejaría de coincidir con lo ENVIADO.
    const clamped = Number(Math.min(Math.max(0, next), max).toFixed(decimalPlaces));
    onChange(clamped <= 0 ? "" : String(clamped));
  };

  const decrement = () => emit(current - 1);
  const increment = () => emit(current + 1);

  const handleText = (raw: string) => {
    // Un decimal rechazado viaja como el texto tecleado: el consumidor lo ve
    // inválido (no vacío) y bloquea continuar.
    const result = readQuantityInput(raw, { decimalPlaces, max });
    const next = result.rejectedText ?? result.value;
    if (next !== value) onChange(next);
  };

  return (
    <div className="shrink-0 flex flex-col items-center gap-1">
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={decrement}
          disabled={isDisabled}
          className="w-7 h-7 rounded-md border border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer bg-transparent disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Reducir cantidad"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5"><path d="M5 12h14"/></svg>
        </button>

        <input
          type="text"
          inputMode={decimalPlaces === 0 ? "numeric" : "decimal"}
          value={value}
          aria-invalid={message ? true : undefined}
          disabled={isDisabled}
          placeholder="0"
          onChange={(event) => handleText(event.target.value)}
          onFocus={(event) => event.target.select()}
          className="w-16 text-center text-sm font-semibold bg-transparent border border-slate-300 dark:border-slate-600 rounded-md py-1 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500 disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label={label}
        />

        <button
          type="button"
          onClick={increment}
          disabled={isDisabled}
          className="w-7 h-7 rounded-md border border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer bg-transparent disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Aumentar cantidad"
        >
          <PlusIcon className="w-3.5 h-3.5" />
        </button>
      </div>
      {message && (
        <p role="alert" className="max-w-44 text-center text-[11px] leading-tight text-rose-600 dark:text-rose-400">
          {message}
        </p>
      )}
    </div>
  );
}
