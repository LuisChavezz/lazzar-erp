"use client";

import { useRef, useState, type FormEvent } from "react";
import { MainDialog } from "@/src/components/MainDialog";
import { Loader } from "@/src/components/Loader";
import { EmptyLines } from "@/src/components/DetailDialogPrimitives";
import { FormInput } from "@/src/components/FormInput";
import { MoneyInput } from "@/src/components/MoneyInput";
import { FormSelect } from "@/src/components/FormSelect";
import { FormCancelButton, FormSubmitButton } from "@/src/components/FormButtons";
import { SUPPLIER_TYPE_CONFIG } from "@/src/features/suppliers/constants/supplierTypes";
import { useMaquilaSuppliers } from "@/src/features/suppliers/hooks/useMaquileros";
import { formatAmountNoCurrency, formatQuantityValue } from "@/src/utils/formatCurrency";
import { getMexicoTodayDate } from "@/src/utils/mexicoTime";
import {
  SALIDA_MAQUILA_ORIGENES,
  salidaMaquilaIncludesBordadores,
  salidaMaquilaSupplierLabel,
} from "../constants/salidaMaquilaOrigen";
import { useCreateSalidaMaquila } from "../hooks/useSalidaMaquilaMutations";
import type {
  SalidaMaquilaOrdenSeed,
  SalidaMaquilaOrigen,
} from "../interfaces/salida-maquila.interface";
import {
  buildCreateSalidaMaquilaBody,
  draftProblems,
  hasInvalidPrice,
  hasInvalidQty,
  initialDraft,
  lineImporte,
  lineQty,
  linesToSend,
  piezasParaLlenar,
  toDetalles,
  type DraftProblem,
  type SalidaMaquilaDraftLine,
} from "../utils/salidaMaquilaDraft";
import { parseSalidaMaquilaCreateError, type SalidaMaquilaCreateError } from "../utils/salidaMaquilaErrors";

const problemText = (problem: DraftProblem, origen: SalidaMaquilaOrigen): string =>
  ({
    cantidad: "Las piezas deben ser números enteros.",
    sin_piezas: "Captura cuántas piezas salen.",
    excede: `Son más piezas de las que quedan por enviar de esta ${origen}.`,
    precio: "Cada prenda que sale necesita su precio de maquila (mayor que 0, con punto decimal).",
  })[problem];

/**
 * "Generar SM" desde una orden (OP, OB u OR, EC-911): maquilero, compromiso y
 * las prendas que salen con su precio. El tope es por orden: lo programado
 * menos lo ya enviado.
 *
 * - OP: el maquilero y el precio parten de los de la OP.
 * - OB: puede ir a un maquilero o a un bordador (EC-1173) y parte de su
 *   proveedor si es uno de los dos; el precio, en blanco.
 * - OR: sin maquilero ni precio propuestos.
 *
 * Siempre viaja el maquilero elegido y los renglones explícitos: en OB y OR un
 * alta sin renglones es un 400 (no tienen costo de maquila).
 *
 * `seed` llega de quien abre el diálogo: la OP la pide al abrirlo (su retrieve
 * trae los ids de renglón y el costo); OB y OR pasan los `detalles` que su
 * página ya cargó.
 */
export function GenerarSalidaMaquilaDialog({
  origen,
  seed,
  isLoading = false,
  isError = false,
  yaEnviadas,
  open,
  onClose,
}: {
  origen: SalidaMaquilaOrigen;
  seed: SalidaMaquilaOrdenSeed | undefined;
  isLoading?: boolean;
  isError?: boolean;
  /** Piezas de esta orden en SM no canceladas. */
  yaEnviadas: number;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <MainDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Generar salida a maquila"
      description={`Registra las prendas de esta ${origen} que salen a confeccionarse con un ${salidaMaquilaSupplierLabel(origen).toLowerCase()}.`}
      maxWidth="900px"
      showCloseButton={false}
    >
      {isLoading ? (
        <div className="py-12 flex justify-center">
          <Loader />
        </div>
      ) : isError || !seed ? (
        <EmptyLines>
          No se pudo cargar la {SALIDA_MAQUILA_ORIGENES[origen].nombre}. Cierra e intenta de nuevo.
        </EmptyLines>
      ) : (
        <SalidaMaquilaForm seed={seed} yaEnviadas={yaEnviadas} onClose={onClose} />
      )}
    </MainDialog>
  );
}

function SalidaMaquilaForm({
  seed,
  yaEnviadas,
  onClose,
}: {
  seed: SalidaMaquilaOrdenSeed;
  yaEnviadas: number;
  onClose: () => void;
}) {
  const { origen } = seed;
  const includeBordadores = salidaMaquilaIncludesBordadores(origen);
  const supplierLabel = salidaMaquilaSupplierLabel(origen);
  const {
    suppliers,
    isLoading: loadingSuppliers,
    isInitialError: suppliersError,
  } = useMaquilaSuppliers({ includeBordadores });
  const create = useCreateSalidaMaquila(origen, seed.ordenId);
  const today = getMexicoTodayDate();

  // `null` = el usuario aún no elige: se propone el maquilero de la orden solo
  // si está entre las opciones (el proveedor de una OB puede no ser maquilero
  // ni bordador, y un valor fuera de ellas se enviaría sin verse).
  const [maquileroElegido, setMaquileroElegido] = useState<string | null>(null);
  const propuesto =
    seed.centroConfeccion !== null && suppliers.some((s) => s.id === seed.centroConfeccion)
      ? String(seed.centroConfeccion)
      : "";
  const maquilero = maquileroElegido ?? propuesto;
  const [compromiso, setCompromiso] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [lines, setLines] = useState<SalidaMaquilaDraftLine[]>(() =>
    initialDraft(seed.renglones, seed.precioSugerido),
  );
  const [serverError, setServerError] = useState<SalidaMaquilaCreateError | null>(null);
  const [touched, setTouched] = useState(false);
  const [mismoPrecio, setMismoPrecio] = useState("");
  // Lo que se lleva tecleado en "Mismo precio para todas", sin comas; se
  // reparte a los renglones al salir del campo. El ref existe porque al salir
  // `MoneyInput` corrige primero lo capturado ("0012.5" → "12.5") y enseguida
  // llama a `onBlur`, antes del render: el estado aún tendría lo anterior.
  const [mismoPrecioCaptura, setMismoPrecioCaptura] = useState("");
  const mismoPrecioCapturaRef = useRef("");
  /** Al recibir piezas, un renglón sin precio toma el "mismo precio". */
  const conPrecio = (l: SalidaMaquilaDraftLine): SalidaMaquilaDraftLine =>
    mismoPrecio && lineQty(l) > 0 && !l.precio.trim() ? { ...l, precio: mismoPrecio } : l;

  const programadas = lines.reduce((acc, l) => acc + l.enOrden, 0);
  const quedan = Math.max(programadas - yaEnviadas, 0);
  const piezas = lines.reduce((acc, l) => acc + lineQty(l), 0);
  const total = lines.reduce((acc, l) => acc + lineImporte(l), 0);
  const problems = draftProblems(lines, quedan);
  const sinMaquilero = maquilero === "";
  const isPending = create.isPending;

  // Salidas parciales: llenar o vaciar todo de un clic y luego ajustar.
  const llenarTodas = (todas: boolean) => {
    setServerError(null);
    setLines((prev) =>
      prev.map((l) => {
        if (!todas) return { ...l, cantidad: "", precio: l.precio === mismoPrecio ? "" : l.precio };
        return conPrecio({ ...l, cantidad: String(Math.round(l.enOrden)) });
      }),
    );
  };
  const update = (detalleId: number, patch: Partial<SalidaMaquilaDraftLine>) => {
    setServerError(null);
    setLines((prev) => prev.map((l) => (l.detalleId === detalleId ? conPrecio({ ...l, ...patch }) : l)));
  };

  // "Mismo precio": solo a los renglones que salen; los que se llenen después
  // lo toman al recibir piezas (si no tienen ya un precio propio).
  const precioParaTodas = (precio: string) => {
    setServerError(null);
    setMismoPrecio(precio);
    setLines((prev) => prev.map((l) => (lineQty(l) > 0 ? { ...l, precio } : l)));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (problems.length > 0 || sinMaquilero || isPending) return;
    const sentIds = linesToSend(lines).map((l) => l.detalleId);
    const body = buildCreateSalidaMaquilaBody(origen, seed.ordenId, {
      centro_confeccion: Number(maquilero),
      ...(compromiso ? { fecha_compromiso: compromiso } : {}),
      ...(observaciones.trim() ? { observaciones: observaciones.trim() } : {}),
      detalles: toDetalles(lines, origen),
    });
    create.mutate(body, {
      onSuccess: onClose,
      onError: (error) =>
        setServerError(parseSalidaMaquilaCreateError(error, sentIds, "No se pudo generar la salida.")),
    });
  };

  if (quedan <= 0) {
    return (
      <div className="space-y-4">
        <EmptyLines>
          {programadas > 0
            ? `Todas las piezas de esta ${origen} (${formatQuantityValue(programadas)}) ya salieron a maquila. Si una salida se canceló, sus piezas vuelven a estar disponibles.`
            : `Esta ${origen} no tiene piezas que enviar a maquila.`}
        </EmptyLines>
        <div className="flex justify-end">
          <FormCancelButton label="Cerrar" onClick={onClose} />
        </div>
      </div>
    );
  }

  const visibleProblems = touched ? problems.map((p) => problemText(p, origen)) : [];
  if (touched && sinMaquilero) visibleProblems.unshift(`Elige el ${supplierLabel.toLowerCase()}.`);
  const fieldError = (message: string | undefined) => (message ? { message } : undefined);

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <FormSelect
          label={supplierLabel}
          name="centro_confeccion"
          value={maquilero}
          disabled={isPending || loadingSuppliers}
          error={fieldError(serverError?.fields.centro_confeccion)}
          onChange={(e) => {
            setServerError(null);
            setMaquileroElegido(e.target.value);
          }}
        >
          <option value="">{loadingSuppliers ? "Cargando…" : `Selecciona un ${supplierLabel.toLowerCase()}`}</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nombre}
            </option>
          ))}
        </FormSelect>
        <FormInput
          label="Compromiso de entrega (opcional)"
          name="fecha_compromiso"
          type="date"
          min={today}
          value={compromiso}
          disabled={isPending}
          error={fieldError(serverError?.fields.fecha_compromiso)}
          onChange={(e) => {
            setServerError(null);
            setCompromiso(e.target.value);
          }}
        />
        <FormInput
          label="Observaciones (opcional)"
          name="observaciones"
          value={observaciones}
          disabled={isPending}
          error={fieldError(serverError?.fields.observaciones)}
          onChange={(e) => {
            setServerError(null);
            setObservaciones(e.target.value);
          }}
        />
      </div>
      {suppliersError ? (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          No se pudo cargar la lista. Cierra e intenta de nuevo.
        </p>
      ) : (
        !loadingSuppliers &&
        suppliers.length === 0 && (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {includeBordadores ? "Aún no hay maquileros ni bordadores." : "Aún no hay maquileros."} En Compras →
            Proveedores, edita al proveedor y marca «{SUPPLIER_TYPE_CONFIG.es_maquilero.label}»
            {includeBordadores && ` o «${SUPPLIER_TYPE_CONFIG.es_bordador.label}»`}.
          </p>
        )
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-white/10 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-50 dark:bg-white/5">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Quedan <span className="font-semibold tabular-nums">{formatQuantityValue(quedan)}</span> de{" "}
            {formatQuantityValue(programadas)} piezas por enviar
            {yaEnviadas > 0 && <> · {formatQuantityValue(yaEnviadas)} ya salieron</>}
          </p>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500 dark:text-slate-400">Piezas:</span>
            {(
              [
                [true, "Todas"],
                [false, "Ninguna"],
              ] as const
            )
              // Con salidas previas "Todas" siempre rebasaría lo que queda (el
              // tope es por orden, no por renglón): solo queda "Ninguna" (EC-922).
              .filter(([todas]) => !todas || yaEnviadas === 0)
              .map(([todas, label]) => (
                <button
                  key={label}
                  type="button"
                  disabled={isPending}
                  onClick={() => llenarTodas(todas)}
                  className="rounded-full border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
                >
                  {label}
                </button>
              ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            Mismo precio para todas
            <MoneyInput
              plain
              decimals={4}
              placeholder="$"
              aria-label="Precio de maquila para todas las prendas"
              disabled={isPending}
              value={mismoPrecioCaptura}
              onValueChange={(raw) => {
                mismoPrecioCapturaRef.current = raw;
                setMismoPrecioCaptura(raw);
              }}
              onBlur={() => {
                const precio = mismoPrecioCapturaRef.current.trim();
                if (precio) precioParaTodas(precio);
              }}
              className="w-32 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-2 py-1 text-right tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </label>
        </div>
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white dark:bg-zinc-900">
              <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-white/10">
                <th className="px-4 py-2 font-medium">Prenda</th>
                <th className="px-3 py-2 font-medium text-right">En la {origen}</th>
                <th className="px-3 py-2 font-medium text-right">Piezas que salen</th>
                <th className="px-3 py-2 font-medium text-right">Precio</th>
                <th className="px-4 py-2 font-medium text-right">Importe</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/5">
              {lines.map((l) => {
                const lineError = serverError?.lines[l.detalleId];
                // Al momento, no solo tras enviar: lo tecleado se queda como está.
                const qtyBad = hasInvalidQty(l);
                // Lo tecleado no válido, al momento; el que falta, tras enviar.
                const priceBad = hasInvalidPrice(l) || (touched && lineQty(l) > 0 && l.precio.trim() === "");
                return (
                  <tr
                    key={l.detalleId}
                    className={
                      lineError
                        ? "bg-rose-50/60 dark:bg-rose-500/5"
                        : lineQty(l) === 0 && !qtyBad
                          ? "opacity-60"
                          : undefined
                    }
                  >
                    <td className="px-4 py-2 text-slate-700 dark:text-slate-200">
                      {l.descripcion}
                      {lineError && (
                        <p role="alert" className="mt-0.5 text-xs text-rose-600 dark:text-rose-400">
                          {lineError}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        disabled={isPending}
                        title={
                          yaEnviadas > 0
                            ? "Enviar las de este renglón, hasta lo que queda por enviar"
                            : "Enviar todas las de este renglón"
                        }
                        onClick={() =>
                          update(l.detalleId, {
                            cantidad: String(piezasParaLlenar(lines, l.detalleId, quedan, yaEnviadas)),
                          })
                        }
                        className="rounded-md px-1.5 tabular-nums text-slate-500 hover:text-sky-600 dark:hover:text-sky-400 hover:underline cursor-pointer"
                      >
                        {formatQuantityValue(l.enOrden)}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label={`Piezas de ${l.descripcion}`}
                        aria-invalid={qtyBad || !!lineError || undefined}
                        value={l.cantidad}
                        disabled={isPending}
                        onChange={(e) => update(l.detalleId, { cantidad: e.target.value })}
                        className={`w-20 rounded-lg border bg-white dark:bg-zinc-900 px-2 py-1 text-right font-semibold tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                          qtyBad || lineError ? "border-rose-400" : "border-slate-200 dark:border-white/10"
                        }`}
                      />
                    </td>
                    <td className="px-3 py-2 text-right">
                      <MoneyInput
                        plain
                        decimals={4}
                        aria-label={`Precio de maquila de ${l.descripcion}`}
                        aria-invalid={priceBad || undefined}
                        value={l.precio}
                        disabled={isPending}
                        onValueChange={(raw) => update(l.detalleId, { precio: raw })}
                        className={`w-32 rounded-lg border bg-white dark:bg-zinc-900 px-2 py-1 text-right tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                          priceBad ? "border-rose-400" : "border-slate-200 dark:border-white/10"
                        }`}
                      />
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums font-semibold text-slate-800 dark:text-white">
                      {lineQty(l) > 0 ? formatAmountNoCurrency(lineImporte(l)) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {(visibleProblems.length > 0 || (serverError && serverError.messages.length > 0)) && (
        <div role="alert" className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300 space-y-1">
          {serverError?.messages.map((m) => (
            <p key={`server-${m}`}>{m}</p>
          ))}
          {visibleProblems.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 dark:border-white/10 pt-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Salen <span className="font-semibold tabular-nums">{formatQuantityValue(piezas)}</span> piezas · Total{" "}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatAmountNoCurrency(total)}
          </span>
          {piezas > 0 && piezas < quedan && (
            <span className="block text-xs text-slate-500 dark:text-slate-400">
              Salida parcial: {formatQuantityValue(quedan - piezas)} piezas quedan para otra salida.
            </span>
          )}
        </p>
        <div className="flex gap-2 justify-end">
          <FormCancelButton label="Cancelar" onClick={onClose} disabled={isPending} />
          <FormSubmitButton isPending={isPending} loadingLabel="Generando…">
            Generar SM
          </FormSubmitButton>
        </div>
      </div>
    </form>
  );
}
