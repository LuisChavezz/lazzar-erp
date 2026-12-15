"use client";

import { useState } from "react";
import { FormInput } from "@/src/components/FormInput";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import { formatQuantityValue } from "@/src/utils/formatCurrency";
import type { SpecialOrderTalla } from "../interfaces/special-order.interface";
import {
  isAdjustedTalla,
  materialConsumptionTotal,
  type SampleMaterialConsumptionInput,
  tallaConsumption,
  tallaConsumptionText,
  totalPieces,
} from "../utils/sampleMaterialConsumption";

interface SampleMaterialSizeConsumptionProps {
  /** Nombre del material, para las etiquetas accesibles. */
  materialName: string;
  material: SampleMaterialConsumptionInput;
  /** Tallas que el alta genera, en el orden de la línea. */
  tallas: readonly SpecialOrderTalla[];
  /** Clave de la unidad del material ("m", "pz"); vacía si aún no se elige. */
  unitLabel: string;
  disabled: boolean;
  getTallaError: (tallaId: number) => string | undefined;
  /** Error del backend sobre el consumo por talla, sin talla concreta. */
  stripError?: string;
  onToggle: (checked: boolean) => void;
  onChangeOverrides: (next: Record<string, string>) => void;
}

/**
 * Pie de un material en el Paso 2 del alta: "Varía por talla" y el total que
 * se consumirá. Con la casilla marcada, una casilla por talla llena con el
 * consumo por pieza; solo se corrigen las que cambian (lo normal: la tela de
 * las tallas grandes). Las no tocadas siguen al consumo por pieza.
 */
export function SampleMaterialSizeConsumption({
  materialName,
  material,
  tallas,
  unitLabel,
  disabled,
  getTallaError,
  stripError,
  onToggle,
  onChangeOverrides,
}: SampleMaterialSizeConsumptionProps) {
  // La última talla editada: ofrece copiar su valor a las tallas siguientes.
  const [lastEditedId, setLastEditedId] = useState<number | null>(null);

  const total = materialConsumptionTotal(material, tallas);
  const pieces = totalPieces(tallas);
  const varies = material.varia_por_talla && tallas.length > 1;
  const adjustedCount = varies ? tallas.filter((talla) => isAdjustedTalla(material, talla.id)).length : 0;
  const unit = unitLabel ? ` ${unitLabel}` : "";

  const setOverride = (tallaId: number, value: string) =>
    onChangeOverrides({ ...material.cantidad_por_talla, [String(tallaId)]: value });

  /** Un ajuste vacío o igual al consumo por pieza deja de serlo: la talla vuelve a seguir al base. */
  const settleOverride = (tallaId: number) => {
    const key = String(tallaId);
    const raw = material.cantidad_por_talla[key];
    if (raw === undefined) return;
    const base = tallaConsumption({ ...material, varia_por_talla: false }, tallaId);
    if (raw.trim() === "" || tallaConsumption(material, tallaId) === base) {
      const next = { ...material.cantidad_por_talla };
      delete next[key];
      onChangeOverrides(next);
    }
  };

  const editedIndex = tallas.findIndex((talla) => talla.id === lastEditedId);
  const edited = editedIndex >= 0 ? tallas[editedIndex] : null;
  const editedValue = edited ? tallaConsumption(material, edited.id) : null;
  const following = editedIndex >= 0 ? tallas.slice(editedIndex + 1) : [];
  const canApplyToFollowing =
    varies &&
    edited !== null &&
    editedValue !== null &&
    following.some((talla) => tallaConsumption(material, talla.id) !== editedValue);

  const applyToFollowing = () => {
    if (!edited) return;
    const text = tallaConsumptionText(material, edited.id);
    const next = { ...material.cantidad_por_talla };
    for (const talla of following) next[String(talla.id)] = text;
    onChangeOverrides(next);
  };

  const followingLabel =
    following.length === 1
      ? following[0].talla_nombre
      : `${following[0]?.talla_nombre} a ${following.at(-1)?.talla_nombre}`;
  const firstTallaError = tallas
    .map((talla) => {
      const message = getTallaError(talla.id);
      return message ? `${talla.talla_nombre}: ${message}` : null;
    })
    .find(Boolean);

  return (
    <div className="col-span-2 sm:col-span-5 -mt-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {tallas.length > 1 ? (
          <label className="inline-flex min-h-8 items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={material.varia_por_talla}
              disabled={disabled}
              onChange={(event) => onToggle(event.target.checked)}
              aria-label={`${materialName}: el consumo varía por talla`}
              className="h-4 w-4 accent-sky-600 cursor-pointer"
            />
            Varía por talla
            {adjustedCount > 0 && (
              <span className="font-normal text-slate-500 dark:text-slate-400">
                · {adjustedCount === 1 ? "1 talla ajustada" : `${adjustedCount} tallas ajustadas`}
              </span>
            )}
          </label>
        ) : (
          <span />
        )}
        <p className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400" aria-live="polite">
          {total !== null ? (
            <>
              Total:{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {formatQuantityValue(total)}
                {unit}
              </span>{" "}
              para {formatQuantityValue(pieces)} {pieces === 1 ? "pieza" : "piezas"}, sin desperdicio
            </>
          ) : (
            "Captura el consumo para ver el total."
          )}
        </p>
      </div>

      {varies && (
        <div className="mt-2 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 p-3">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(4.75rem,1fr))] gap-2">
            {tallas.map((talla) => {
              const adjusted = isAdjustedTalla(material, talla.id);
              const value = tallaConsumption(material, talla.id);
              const error = getTallaError(talla.id);
              return (
                <div key={talla.id} className="min-w-0">
                  <div className="mb-1 flex items-baseline justify-between gap-1 text-[11px]">
                    <span
                      className={
                        adjusted
                          ? "font-bold text-slate-900 dark:text-white"
                          : "font-medium text-slate-600 dark:text-slate-300"
                      }
                    >
                      {talla.talla_nombre}
                    </span>
                    <span className="tabular-nums text-slate-500 dark:text-slate-400">
                      {value === 0 ? "no lleva" : `${formatQuantityValue(talla.cantidad)} pz`}
                    </span>
                  </div>
                  <FormInput
                    variant="compact"
                    type="text"
                    inputMode="decimal"
                    aria-label={`Consumo por pieza de ${materialName} en talla ${talla.talla_nombre}`}
                    aria-invalid={error ? true : undefined}
                    className="px-2 text-right tabular-nums"
                    value={tallaConsumptionText(material, talla.id)}
                    disabled={disabled}
                    onChange={(event) => {
                      setOverride(talla.id, sanitizeDecimalInput(event.target.value, 2));
                      setLastEditedId(talla.id);
                    }}
                    onBlur={() => settleOverride(talla.id)}
                  />
                </div>
              );
            })}
          </div>

          {(firstTallaError || stripError) && (
            <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
              {firstTallaError ?? stripError}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Las tallas que no cambies usan el consumo por pieza. Pon 0 en una talla que no lleva
              este material.
            </p>
            {canApplyToFollowing && edited && (
              <button
                type="button"
                onClick={applyToFollowing}
                disabled={disabled}
                className="rounded-lg border border-slate-300 dark:border-white/15 bg-white dark:bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Usar {formatQuantityValue(editedValue ?? 0)} en {followingLabel}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
