"use client";

import { useLayoutEffect, useState } from "react";

import {
  FormSecondaryButton,
  FormSubmitButton,
} from "@/src/components/FormButtons";
import { FormTextarea } from "@/src/components/FormTextarea";
import { Loader } from "@/src/components/Loader";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import {
  ExclamationTriangleIcon,
  InfoIcon,
} from "@/src/components/Icons";
import { PackingBoxesBoard } from "./PackingBoxesBoard";
import {
  usePackingStep2Form,
  type PackingZeroPendingCause,
} from "../hooks/usePackingStep2Form";
import { StaleDataReloadNotice } from "@/src/components/StaleDataReloadNotice";
import { isReloadBlocking, type StaleDataReloadState } from "@/src/utils/staleDataReload";
import { PACKING_CAPTURE_CLEAN, type PackingCaptureState } from "../constants/packingCapture";
import type { PackingStep1Values } from "../schemas/packing.schema";
import type { PackingPendingCreate } from "../hooks/useCreatePacking";

/** Aviso del alta pendiente; lo nombran los botones que bloquea. */
export const PACKING_PENDING_NOTE_ID = "embarque-sin-respuesta-note";

interface PackingWizardStep2Props {
  step1: PackingStep1Values;
  onBack: () => void;
  /** Volver al Paso 1 sin este surtido, que ya no está disponible. */
  onPickAnother: () => void;
  onSuccess: () => void;
  onCaptureChange: (capture: PackingCaptureState) => void;
  /** El alta pendiente de `PackingForm` (`usePackingPendingCreate`, EC-1082). */
  pendingCreate: PackingPendingCreate;
}

/**
 * Copy del aviso "sin pendiente" cuando SÍ hay líneas (ver `zeroPendingCause`
 * en `usePackingStep2Form`) — distingue "ya se empacó todo" de "nunca se
 * asignó nada" en primer lugar, para no sugerir un empaque que nunca ocurrió.
 * Ninguna de las dos redacta el estado como un error del usuario: ambas son
 * datos históricos del picking, no algo que se hizo mal en este asistente.
 */
const ZERO_PENDING_COPY: Record<PackingZeroPendingCause, { title: string; subtitle: string }> = {
  "fully-packed": {
    title: "Este surtido ya fue completamente empacado",
    subtitle: "Regresa para elegir otro surtido.",
  },
  "never-assigned": {
    title: "Este surtido no tiene cantidad asignada para empacar",
    subtitle:
      "Sus líneas no tienen cantidad asignada — puede tratarse de un surtido registrado antes de que existiera la captura parcial por tallas. Regresa para elegir otro surtido.",
  },
  mixed: {
    title: "Este surtido ya no tiene nada pendiente por empacar",
    subtitle: "Regresa para elegir otro surtido.",
  },
};

/** Aviso de la recarga tras un envío rechazado por datos viejos. */
const RELOAD_COPY: Record<Exclude<StaleDataReloadState, "idle">, string> = {
  updating: "Las cantidades por empacar cambiaron. Actualizando pendientes…",
  updated: "Las cantidades por empacar cambiaron. Ya están actualizadas: revisa las cajas y vuelve a registrar.",
  failed: "Las cantidades por empacar cambiaron y no se pudieron actualizar. Tu captura sigue aquí.",
};

export function PackingWizardStep2({
  step1,
  onBack,
  onPickAnother,
  onSuccess,
  onCaptureChange,
  pendingCreate,
}: PackingWizardStep2Props) {
  const {
    rows,
    pendingRowsCount,
    zeroPendingCause,
    picking,
    isLoading,
    isInitialError,
    isUnavailable,
    refetch,
    header,
    setHeader,
    boxes,
    setBoxes,
    boxLines,
    status,
    pesoTotal,
    selectedCount,
    incompletas,
    fraccionariasMensaje,
    serverBanner,
    dismissBanner,
    reloadState,
    reloadPending,
    dismissReloadNotice,
    isPending,
    isDirty,
    handleSubmit,
    isBlocked,
    retryPendingCreate,
  } = usePackingStep2Form({ pickingId: step1.picking, onSuccess, pendingCreate });
  // Nota colapsada por defecto; abierta si ya trae texto.
  const [notaAbierta, setNotaAbierta] = useState(header.observaciones.trim() !== "");

  // El diálogo vive más arriba y necesita saber si salir perdería algo. Al
  // desmontar (Regresar, registrar o cerrar) ya no hay captura que proteger.
  // `useLayoutEffect`: con `useEffect`, Escape justo después de enviar todavía
  // veía `isPending: false` y abría la confirmación.
  useLayoutEffect(() => {
    onCaptureChange({ isDirty, isPending });
    return () => onCaptureChange(PACKING_CAPTURE_CLEAN);
  }, [isDirty, isPending, onCaptureChange]);

  if (isLoading) {
    return (
      <Loader
        className="py-12"
        title="Cargando pendientes"
        message="Consultando lo que queda por empacar de este surtido..."
      />
    );
  }

  if (isUnavailable) {
    return (
      <div className="space-y-4">
        <div
          role="alert"
          className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-900/20 p-6 text-center"
        >
          <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
            Este surtido ya no está disponible para empacar
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
            Cambió desde que lo elegiste. Elige otro de la lista.
          </p>
        </div>
        <div className="flex justify-start">
          <FormSecondaryButton label="Elegir otro surtido" onClick={onPickAnother} />
        </div>
      </div>
    );
  }

  if (isInitialError) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-900/20 p-6 text-center">
          <p className="text-sm font-semibold text-red-600 dark:text-red-400">
            No se pudieron cargar los pendientes del surtido
          </p>
          <p className="text-xs text-red-500 dark:text-red-300 mt-1">
            Revisa tu conexión y vuelve a intentarlo.
          </p>
        </div>
        <div className="flex flex-wrap justify-between gap-3">
          <FormSecondaryButton label="Regresar" onClick={onBack} />
          <FormSecondaryButton label="Reintentar" onClick={() => void refetch()} />
        </div>
      </div>
    );
  }

  const noPending = rows.length === 0 || pendingRowsCount === 0;

  const miles = (n: number) => n.toLocaleString("es-MX", { maximumFractionDigits: 4 });
  const cajasTxt = (ns: number[], uno: string, varios: string) =>
    ns.length === 1 ? `Caja ${ns[0]} ${uno}` : `Cajas ${ns.join(", ")} ${varios}`;
  // Primer motivo que impide registrar, dicho en el pie junto al botón.
  const bloqueo =
    fraccionariasMensaje
      ? "Piezas fraccionarias"
      : reloadState === "updating"
      ? "Actualizando pendientes…"
      : reloadState === "failed"
      ? "Actualiza los pendientes para registrar"
      : status.excedidas.length > 0
      ? "Hay piezas de más"
      : incompletas.length > 0
      ? incompletas.length === 1
        ? "1 prenda incompleta"
        : `${incompletas.length} prendas incompletas`
      : status.cajasVacias.length > 0
        ? cajasTxt(status.cajasVacias, "vacía", "vacías")
        : status.cajasSinPeso.length > 0
          ? status.cajasSinPeso.length === 1
            ? `Falta el peso de la caja ${status.cajasSinPeso[0]}`
            : `Falta el peso de las cajas ${status.cajasSinPeso.join(", ")}`
          : null;
  const bloqueado = bloqueo !== null;
  // Rojo solo si el motivo que se muestra es el de las piezas de más.
  const bloqueoEnRojo = !isReloadBlocking(reloadState) && status.excedidas.length > 0;
  const primeraIncompleta = incompletas[0];
  // Dejar una prenda entera para después sí es válido; solo se avisa.
  const omitidas = selectedCount > 0 ? status.omitidas.length : 0;

  return (
    // `noValidate`: el esquema y el banner deciden, no el globo nativo.
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void handleSubmit();
      }}
      className="w-full space-y-4"
    >
      {/* ── Resumen del surtido en una línea ────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-slate-50 dark:bg-white/5 px-4 py-2.5 text-xs">
        <span className="font-mono font-bold text-slate-800 dark:text-white">{picking?.folio ?? "—"}</span>
        <span className="text-slate-300 dark:text-slate-600">·</span>
        <span className="font-mono font-semibold text-sky-700 dark:text-sky-300">{picking?.pedido_folio ?? "—"}</span>
        <span className="text-slate-300 dark:text-slate-600">·</span>
        <span className="min-w-0 truncate font-semibold text-slate-700 dark:text-slate-200" title={picking?.cliente_nombre ?? undefined}>
          {picking?.cliente_nombre ?? "—"}
        </span>
        <span className="ml-auto rounded-full bg-white dark:bg-white/10 border border-slate-200 dark:border-white/10 px-2 py-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          {picking?.almacen_actual_nombre ?? "—"}
        </span>
      </div>

      {/* ── Aviso de dato desactualizado (no fatal) ─────────────────────── */}
      <StaleDataReloadNotice
        state={reloadState}
        copy={RELOAD_COPY}
        onRetry={() => void reloadPending()}
        onDismiss={dismissReloadNotice}
      />

      {/* ── Banner de error ─────────────────────────────────────────────── */}
      {/* Pendiente fraccionario (surtido anterior a nucleo-erp#1814): no hay
          embarque válido; se dice por qué en vez de enviar y recargar. */}
      {fraccionariasMensaje && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-800/60 dark:bg-amber-900/20 px-4 py-3"
        >
          <ExclamationTriangleIcon className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <p className="min-w-0 flex-1 text-sm font-semibold text-amber-800 dark:text-amber-200">{fraccionariasMensaje}</p>
        </div>
      )}

      {serverBanner && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-900/20 px-4 py-3"
        >
          <ExclamationTriangleIcon className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
          <p className="min-w-0 flex-1 text-sm font-semibold text-rose-700 dark:text-rose-300">{serverBanner}</p>
          <button
            type="button"
            onClick={dismissBanner}
            aria-label="Descartar aviso"
            className="shrink-0 p-1 rounded-lg text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* `min-w-0`: un fieldset no baja de su ancho mínimo, y en un teléfono la
          tabla lo sacaba del diálogo en vez de hacer scroll. */}
      {/* Sin respuesta del servidor: no se edita ni se reenvía otro embarque
          hasta que «Reintentar envío» tenga una respuesta definitiva. */}
      {isBlocked && (
        <PendingCreateNotice
          id={PACKING_PENDING_NOTE_ID}
          documento="embarque"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={retryPendingCreate}
        />
      )}

      <fieldset disabled={isPending || isBlocked} className="min-w-0 space-y-4">
        {noPending ? (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-900/20 p-6 flex items-start gap-4">
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <InfoIcon className="w-5 h-5" />
            </div>
            {rows.length === 0 ? (
              <div>
                <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                  Este surtido no tiene líneas registradas
                </h3>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">Regresa para elegir otro surtido.</p>
              </div>
            ) : (
              <div>
                <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                  {ZERO_PENDING_COPY[zeroPendingCause ?? "mixed"].title}
                </h3>
                <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                  {ZERO_PENDING_COPY[zeroPendingCause ?? "mixed"].subtitle}
                </p>
              </div>
            )}
          </div>
        ) : (
          <>
            <PackingBoxesBoard
              rows={rows}
              boxLines={boxLines}
              boxes={boxes}
              setBoxes={setBoxes}
              status={status}
              pesoTotal={pesoTotal}
            />

            {primeraIncompleta ? (
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                {primeraIncompleta.etiqueta}: {primeraIncompleta.falta === 1 ? "falta" : "faltan"}{" "}
                {miles(primeraIncompleta.falta)}. {primeraIncompleta.consejo}
              </p>
            ) : (
              omitidas > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Embarque parcial:{" "}
                  {omitidas === 1 ? "1 prenda queda pendiente." : `${omitidas} prendas quedan pendientes.`}
                </p>
              )
            )}

            <section>
              <div className="flex flex-wrap items-end gap-4">
                {!notaAbierta && (
                  <button
                    type="button"
                    onClick={() => setNotaAbierta(true)}
                    className="text-xs font-semibold text-accent hover:underline cursor-pointer"
                  >
                    + Agregar nota
                  </button>
                )}
              </div>
              {notaAbierta && (
                <div className="mt-3">
                  <FormTextarea
                    label="Nota del embarque (opcional)"
                    name="observaciones"
                    placeholder="Notas del embarque"
                    rows={2}
                    value={header.observaciones}
                    onChange={(event) => setHeader((prev) => ({ ...prev, observaciones: event.target.value }))}
                  />
                </div>
              )}
            </section>
          </>
        )}
      </fieldset>

      {/* ── Pie: resumen + acción ───────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-white/10 pt-3">
        {/* Ni a media petición ni sin respuesta confirmada: volver a capturar
            permitiría reenviar el mismo embarque con otra clave. */}
        <FormSecondaryButton
          label="Regresar"
          onClick={() => {
            if (isPending || isBlocked) return;
            onBack();
          }}
          disabled={isPending || isBlocked}
          aria-describedby={isBlocked ? PACKING_PENDING_NOTE_ID : undefined}
        />
        <div className="flex items-center gap-3">
          {!noPending && (
            <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
              <b className="text-slate-800 dark:text-slate-100">{miles(status.acomodadas)} pzas</b>
              {" en "}
              <b className="text-slate-800 dark:text-slate-100">
                {boxes.length} {boxes.length === 1 ? "caja" : "cajas"}
              </b>
              {pesoTotal !== null && <> · {miles(pesoTotal)} kg</>}
              {bloqueado && (
                <span
                  className={`ml-2 font-semibold ${
                    bloqueoEnRojo ? "text-red-600 dark:text-red-400" : "text-amber-700 dark:text-amber-400"
                  }`}
                >
                  {bloqueo}
                </span>
              )}
            </p>
          )}
          {/* `disabled` incluye `isPending`: ver `FormSubmitButton`. */}
          <FormSubmitButton
            isPending={isPending}
            loadingLabel="Registrando..."
            disabled={isPending || isBlocked || selectedCount === 0 || bloqueado}
            aria-describedby={isBlocked ? PACKING_PENDING_NOTE_ID : undefined}
          >
            Registrar embarque
          </FormSubmitButton>
        </div>
      </div>
    </form>
  );
}
