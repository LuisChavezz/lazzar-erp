"use client";

import { useState, type KeyboardEvent, type SetStateAction } from "react";

import { SkuCode } from "@/src/components/SkuCode";
import { BoxIcon, CheckIcon, PlusIcon } from "@/src/components/Icons";
import { sanitizeDecimalInput } from "@/src/utils/decimal";
import { readQuantityInput } from "@/src/utils/quantityInput";
import { hasLineCode, type LineCodes } from "@/src/utils/sku";
import { describeVariant } from "@/src/utils/variantLabel";
import { packingLineProductoNombre } from "../utils/packingLineLabel";
import type { PackingOnboardingLine } from "../interfaces/packing-onboarding.interface";
import {
  boxQty,
  canUndoBoxes,
  fillRemaining,
  moveLineTo,
  newPackingBox,
  pendingBoxPieces,
  remainingFor,
  removeBox,
  setBoxLineQty,
  type PackingBox,
  type PackingBoxLine,
  type PackingBoxesStatus,
  type PackingBoxesUndo,
} from "../utils/packingBoxes";

interface PackingBoxesBoardProps {
  rows: PackingOnboardingLine[];
  boxLines: PackingBoxLine[];
  boxes: PackingBox[];
  setBoxes: (update: SetStateAction<PackingBox[]>) => void;
  status: PackingBoxesStatus;
  pesoTotal: number | null;
}

const MAX_COLUMNAS_CAJA = 3;

const miles = (n: number) =>
  n.toLocaleString("es-MX", { maximumFractionDigits: 4 });

/**
 * Tablero de cajas del embarque: una columna por caja, una fila por prenda.
 * El usuario reparte piezas tecleando en la celda o con atajos (toda la
 * prenda a la caja activa, lo que falta a la caja activa). "Falta" por fila
 * dice qué queda sin acomodar; se envía tal cual como `cajas`.
 */
export function PackingBoxesBoard({
  rows,
  boxLines,
  boxes,
  setBoxes,
  status,
  pesoTotal,
}: PackingBoxesBoardProps) {
  const [activa, setActiva] = useState(0);
  const [borrado, setBorrado] = useState<PackingBoxesUndo | null>(null);
  // Aviso de la última celda tecleada (un decimal rechazado, EC-1087) y lo
  // tecleado en cada celda rechazada, que se sigue mostrando ("1.5") mientras
  // su cantidad quede vacía: así no se convierte en otro número.
  const [celdaAviso, setCeldaAviso] = useState<string | null>(null);
  const [rechazadas, setRechazadas] = useState<Record<string, string>>({});
  const deshacible = borrado !== null && canUndoBoxes(borrado, boxes, boxLines) ? borrado : null;
  const caja = Math.min(activa, boxes.length - 1);

  const lineByKey = new Map(boxLines.map((l) => [l.key, l]));
  const visibles = rows.filter((r) => lineByKey.has(String(r.picking_detalle)));
  const yaEmpacadas = rows.length - visibles.length;
  const completo =
    status.pendientes > 0 &&
    status.acomodadas >= status.pendientes &&
    status.excedidas.length === 0;
  const avance =
    status.pendientes > 0
      ? Math.min(100, (status.acomodadas / status.pendientes) * 100)
      : 0;

  const codigosDe = (row: PackingOnboardingLine): LineCodes => ({
    producto_variante_sku: row.producto_variante_sku ?? row.sku_muestra,
    producto_codigo: row.producto_codigo,
    producto_cod_proscai: row.producto_cod_proscai,
  });
  const conCodigos = hasLineCode(visibles.map(codigosDe));

  // Piezas enteras: el embarque no acepta fracciones (nucleo-erp#1814). Un
  // punto o una coma se rechazan con aviso y la celda conserva su valor (antes
  // el punto se descartaba y "1.5" quedaba en 15, EC-1087). Sin tope aquí: lo
  // que pasa de lo pendiente ya se marca como excedido. El peso sí lleva 3
  // decimales.
  const setCelda = (boxIndex: number, line: PackingBoxLine, raw: string) => {
    const previo = boxes[boxIndex]?.contenido[line.key] ?? "";
    const { value, notice, rejectedText } = readQuantityInput(raw, { decimalPlaces: 0 });
    const celda = `${boxIndex}:${line.key}`;
    setCeldaAviso(notice);
    setRechazadas((prev) => {
      const next = { ...prev };
      if (rejectedText !== undefined) next[celda] = rejectedText;
      else delete next[celda];
      return next;
    });
    if (value !== previo) setBoxes((prev) => setBoxLineQty(prev, boxIndex, line, value));
  };
  const setPeso = (boxIndex: number, raw: string) => {
    const limpio = sanitizeDecimalInput(raw, 3);
    setBoxes((prev) =>
      prev.map((b, i) => (i === boxIndex ? { ...b, peso: limpio } : b)),
    );
  };
  const agregarCaja = () => {
    setBoxes((prev) => [...prev, newPackingBox()]);
    setActiva(boxes.length);
  };
  const borrarConDeshacer = (texto: string, despues: PackingBox[]) => {
    setBorrado({ texto, antes: boxes, activaAntes: caja, despues, lineas: boxLines });
    setBoxes(despues);
  };
  const deshacer = () => {
    if (!deshacible) return;
    setBoxes(deshacible.antes);
    setActiva(deshacible.activaAntes);
    setBorrado(null);
  };
  const quitarCaja = (i: number) => {
    borrarConDeshacer(`Se quitó la caja ${i + 1}.`, removeBox(boxes, i));
    setActiva((a) => (a >= i ? Math.max(0, a - 1) : a));
  };
  const faltaAActiva = () =>
    setBoxes((prev) => fillRemaining(prev, caja, boxLines));
  const vaciarTodo = () =>
    borrarConDeshacer(
      "Se vaciaron las cajas.",
      boxes.map((b) => ({ ...b, contenido: {} })),
    );

  const faltaTotal = Math.max(0, status.pendientes - status.acomodadas);
  // Hasta 3 cajas caben como columnas. Con más, la tabla muestra solo la caja
  // activa y una columna "En otras cajas": el ancho no crece con las cajas y
  // nunca hay que deslizar de lado.
  const compacta = boxes.length > MAX_COLUMNAS_CAJA;
  const columnas = compacta ? [caja] : boxes.map((_, i) => i);
  // Enter en el peso no debe registrar el embarque.
  const sinEnviar = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.preventDefault();
  };

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden">
      {/* ── Encabezado: avance y acciones globales ─────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-100 dark:border-white/5">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Cajas del embarque
          </h3>
          <p
            className="text-xs tabular-nums text-slate-500 dark:text-slate-400"
            aria-live="polite"
          >
            <b
              className={
                completo
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-slate-800 dark:text-slate-100"
              }
            >
              {miles(status.acomodadas)}
            </b>{" "}
            de {miles(status.pendientes)} pzas acomodadas
            {yaEmpacadas > 0 && (
              <> · {yaEmpacadas} prendas ya empacadas antes</>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {status.acomodadas > 0 && (
            <button
              type="button"
              onClick={vaciarTodo}
              className="rounded-full px-3 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
            >
              Vaciar cajas
            </button>
          )}
          {faltaTotal > 0 && (
            <button
              type="button"
              onClick={faltaAActiva}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-foreground hover:bg-accent/90 active:scale-95 transition cursor-pointer"
            >
              <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Lo que falta → Caja {caja + 1}
            </button>
          )}
        </div>
      </div>
      <div className="h-1 w-full bg-slate-100 dark:bg-white/5">
        <div
          className={`h-full transition-all duration-300 ${completo ? "bg-emerald-500" : "bg-accent"}`}
          style={{ width: `${avance}%` }}
        />
      </div>

      {/* ── Deshacer ────────────────────────────────────────────────────
          En línea y no en un toast: el diálogo es modal y bloquea los clics
          fuera de él. */}
      <div role="status">
        {deshacible && (
          <p className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-white/5 px-4 py-2 text-xs text-slate-700 dark:text-slate-200">
            {deshacible.texto}
            <button
              type="button"
              onClick={deshacer}
              className="rounded-lg px-2 py-1 font-semibold text-accent dark:text-sky-400 hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              Deshacer
            </button>
          </p>
        )}
      </div>

      {/* ── Cajas: elegir la activa, peso y piezas ─────────────────────── */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2 px-4 py-3 max-h-[30vh] overflow-y-auto bg-slate-50/60 dark:bg-white/2 border-b border-slate-100 dark:border-white/5">
        {boxes.map((box, i) => {
          const activaEsta = i === caja;
          const piezas = pendingBoxPieces(box, boxLines);
          const sinPeso = !(Number.parseFloat(box.peso) > 0);
          // El aviso por caja solo cuando ya lleva piezas: una caja recién
          // creada o vacía no lo muestra (el pie sigue diciendo qué bloquea).
          const avisoPeso = sinPeso && piezas > 0;
          return (
            <div
              key={box.id}
              className={`relative rounded-xl border px-3 py-2 transition-colors ${
                activaEsta
                  ? "border-accent bg-white dark:bg-zinc-900 ring-2 ring-accent/30"
                  : "border-slate-200 dark:border-white/10 bg-white/60 dark:bg-white/5"
              }`}
            >
              <button
                type="button"
                onClick={() => setActiva(i)}
                aria-pressed={activaEsta}
                className="flex w-full items-center gap-2 text-left cursor-pointer"
              >
                <BoxIcon
                  className={`h-4 w-4 ${activaEsta ? "text-accent" : "text-slate-400"}`}
                  aria-hidden="true"
                />
                <span className="text-sm font-bold text-slate-900 dark:text-white">
                  Caja {i + 1}
                </span>
                <span
                  className={`ml-auto text-xs tabular-nums ${
                    piezas > 0
                      ? "font-semibold text-slate-700 dark:text-slate-200"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {piezas > 0 ? `${miles(piezas)} pzas` : "vacía"}
                </span>
              </button>
              {/* Etiqueta visible (el placeholder se borraba al escribir) y el
                  aviso de peso faltante ligado al campo (EC-1088). */}
              <label
                htmlFor={`${box.id}-peso`}
                className="mt-1.5 block text-[11px] font-medium text-slate-500 dark:text-slate-400"
              >
                Peso (kg)<span className="sr-only"> de la caja {i + 1}</span>
              </label>
              <span className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <input
                  id={`${box.id}-peso`}
                  inputMode="decimal"
                  placeholder="0"
                  aria-required="true"
                  aria-invalid={sinPeso}
                  aria-describedby={avisoPeso ? `${box.id}-peso-falta` : undefined}
                  value={box.peso}
                  onChange={(e) => setPeso(i, e.target.value)}
                  onFocus={(e) => {
                    setActiva(i);
                    e.currentTarget.select();
                  }}
                  onKeyDown={sinEnviar}
                  className={`h-8 w-full rounded-lg border bg-transparent px-2 text-right text-sm font-semibold tabular-nums text-slate-900 dark:text-white placeholder:font-normal placeholder:text-slate-400 focus:border-accent focus:outline-none ${
                    sinPeso
                      ? "border-amber-400 dark:border-amber-500/60"
                      : "border-slate-200 dark:border-white/10"
                  }`}
                />
                <span aria-hidden="true">kg</span>
              </span>
              {avisoPeso && (
                <p
                  id={`${box.id}-peso-falta`}
                  className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400"
                >
                  Falta el peso
                </p>
              )}
              {piezas === 0 && faltaTotal > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiva(i);
                    setBoxes((prev) => fillRemaining(prev, i, boxLines));
                  }}
                  className="mt-1.5 w-full rounded-lg bg-accent/10 py-1 text-xs font-semibold text-accent hover:bg-accent/20 cursor-pointer"
                >
                  Meter lo que falta ({miles(faltaTotal)})
                </button>
              )}
              {boxes.length > 1 && (
                <button
                  type="button"
                  onClick={() => quitarCaja(i)}
                  aria-label={`Quitar caja ${i + 1}`}
                  title="Quitar caja (lo que llevaba vuelve a faltar)"
                  className="absolute -top-2 -right-2 grid h-5 w-5 place-items-center rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-800 text-xs text-slate-400 hover:text-red-600 hover:border-red-300 cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
        <button
          type="button"
          onClick={agregarCaja}
          className="flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-xs font-semibold text-slate-500 hover:border-accent hover:text-accent cursor-pointer transition-colors"
        >
          <PlusIcon className="h-4 w-4" aria-hidden="true" />
          Agregar caja
        </button>
      </div>

      {celdaAviso && (
        <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
          {celdaAviso}
        </p>
      )}

      {/* ── Matriz prenda × caja ───────────────────────────────────────── */}
      <div className="max-h-[42vh] overflow-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-white dark:bg-zinc-900 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <tr className="border-b border-slate-100 dark:border-white/5">
              <th className="px-3 py-2 text-left">Prenda</th>
              <th className="px-2 py-2 text-right whitespace-nowrap">Por empacar</th>
              {columnas.map((i) => (
                <th
                  key={boxes[i].id}
                  className={`px-2 py-2 text-center ${i === caja ? "text-accent" : ""}`}
                >
                  Caja {i + 1}
                </th>
              ))}
              {compacta && <th className="px-2 py-2 text-left">En otras cajas</th>}
              <th className="px-4 py-2 text-right">Falta</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
            {visibles.map((row, rowIdx) => {
              const key = String(row.picking_detalle);
              const line = lineByKey.get(key)!;
              const falta = remainingFor(boxes, line);
              const incompleta = status.incompletas.includes(key);
              const nombre = packingLineProductoNombre(row);
              return (
                <tr
                  key={key}
                  className={
                    falta < 0
                      ? "bg-red-50/60 dark:bg-red-500/5"
                      : falta === 0
                        ? "bg-emerald-50/40 dark:bg-emerald-500/5"
                        : incompleta
                          ? "bg-amber-50/60 dark:bg-amber-500/5"
                          : ""
                  }
                >
                  <td className="px-3 py-2 align-top">
                    <div className="flex min-w-0 max-w-[22rem] items-start gap-2">
                      {conCodigos && (
                        <div className="w-20 shrink-0 text-[11px]">
                          <SkuCode linea={codigosDe(row)} />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="flex items-start gap-1.5">
                          <span
                            className="line-clamp-2 font-semibold leading-snug text-slate-800 dark:text-slate-100"
                            title={nombre}
                          >
                            {nombre}
                          </span>
                          {row.talla_nombre && (
                            <span className="shrink-0 rounded-md bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                              {row.talla_nombre}
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {row.color_nombre}
                          {row.color_nombre && boxes.length > 1 && " · "}
                          {boxes.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setBoxes((prev) => moveLineTo(prev, caja, line))
                              }
                              className="font-semibold text-accent hover:underline cursor-pointer"
                              title={`Poner las ${miles(line.pendiente)} piezas en la caja ${caja + 1}`}
                            >
                              Toda a Caja {caja + 1}
                            </button>
                          )}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2 text-right align-top font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                    {miles(line.pendiente)}
                  </td>
                  {columnas.map((i) => {
                    const box = boxes[i];
                    const guardado = box.contenido[key] ?? "";
                    const rechazada = guardado === "" ? rechazadas[`${i}:${key}`] : undefined;
                    const v = rechazada ?? guardado;
                    return (
                      <td
                        key={box.id}
                        className={`px-2 py-2 align-top ${i === caja ? "bg-accent/5" : ""}`}
                      >
                        <input
                          inputMode="numeric"
                          placeholder="0"
                          value={v}
                          aria-invalid={rechazada !== undefined ? true : undefined}
                          onChange={(e) => setCelda(i, line, e.target.value)}
                          data-celda={`${i}:${rowIdx}`}
                          onKeyDown={(e) => {
                            // Enter baja a la siguiente prenda de la misma caja
                            // (como una hoja), nunca envía el embarque.
                            if (e.key !== "Enter") return;
                            e.preventDefault();
                            const sig = e.currentTarget
                              .closest("table")
                              ?.querySelector<HTMLInputElement>(
                                `[data-celda="${i}:${rowIdx + (e.shiftKey ? -1 : 1)}"]`,
                              );
                            sig?.focus();
                          }}
                          onFocus={(e) => {
                            setActiva(i);
                            e.currentTarget.select();
                          }}
                          aria-label={`Piezas de ${describeVariant({ nombre, color: row.color_nombre, talla: row.talla_nombre })} en la caja ${i + 1}`}
                          className={`mx-auto block h-8 w-14 rounded-lg border bg-white dark:bg-zinc-900 text-center text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-accent/30 ${
                            boxQty(box, key) > 0
                              ? "border-accent/50 text-slate-900 dark:text-white"
                              : "border-slate-200 dark:border-white/10 text-slate-400"
                          }`}
                        />
                      </td>
                    );
                  })}
                  {compacta && (
                    <td className="px-2 py-2 align-top">
                      <div className="flex flex-wrap gap-1 pt-1.5">
                        {boxes.map((b, j) =>
                          j === caja || boxQty(b, key) <= 0 ? null : (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => setActiva(j)}
                              title={`Ir a la caja ${j + 1}`}
                              className="rounded-md bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300 hover:bg-accent/10 hover:text-accent cursor-pointer"
                            >
                              C{j + 1}·{miles(boxQty(b, key))}
                            </button>
                          ),
                        )}
                      </div>
                    </td>
                  )}
                  <td className="px-3 py-2 text-right align-top tabular-nums whitespace-nowrap">
                    {falta === 0 ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />{" "}
                        Listo
                      </span>
                    ) : falta < 0 ? (
                      <span className="text-xs font-bold text-red-600 dark:text-red-400">
                        {miles(-falta)} de más
                      </span>
                    ) : (
                      <span
                        className={`text-xs font-bold ${
                          incompleta
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {incompleta && (falta === 1 ? "Falta " : "Faltan ")}
                        {miles(falta)}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="sticky bottom-0 bg-slate-50 dark:bg-zinc-900 text-xs tabular-nums">
            <tr className="border-t-2 border-slate-200 dark:border-white/10">
              <td className="px-4 py-2 font-bold text-slate-700 dark:text-slate-200">
                Total
              </td>
              <td className="px-2 py-2 text-right font-bold text-slate-700 dark:text-slate-200">
                {miles(status.pendientes)}
              </td>
              {columnas.map((i) => (
                <td
                  key={boxes[i].id}
                  className="px-2 py-2 text-center font-bold text-slate-700 dark:text-slate-200"
                >
                  {miles(pendingBoxPieces(boxes[i], boxLines))}
                </td>
              ))}
              {compacta && (
                <td className="px-2 py-2 font-bold text-slate-700 dark:text-slate-200">
                  {miles(status.acomodadas - pendingBoxPieces(boxes[caja], boxLines))} pzas
                </td>
              )}
              <td className="px-4 py-2 text-right font-bold">
                {faltaTotal === 0 ? (
                  <span className="text-emerald-600 dark:text-emerald-400">
                    0
                  </span>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400">
                    {miles(faltaTotal)}
                  </span>
                )}
              </td>
            </tr>
            <tr>
              <td className="px-4 pb-2 text-slate-500 dark:text-slate-400">
                Peso total
              </td>
              <td
                colSpan={columnas.length + (compacta ? 3 : 2)}
                className="px-4 pb-2 text-right font-bold text-slate-800 dark:text-slate-100"
              >
                {pesoTotal === null ? (
                  <span className="font-normal text-slate-400">
                    sin capturar
                  </span>
                ) : (
                  `${miles(pesoTotal)} kg`
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
