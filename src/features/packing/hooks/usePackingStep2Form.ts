"use client";

import { useEffect, useMemo, useRef, useState, type SetStateAction } from "react";
import { safeParseAmount } from "@/src/utils/formatCurrency";
import { usePackingOnboarding } from "./usePackingOnboarding";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import {
  parsePackingError,
  useCreatePacking,
  type PackingPendingCreate,
  type ParsedPackingError,
} from "./useCreatePacking";
import {
  createEmptyPackingHeaderValues,
  PackingHeaderSchema,
  type PackingHeaderValues,
} from "../schemas/packing.schema";
import type { CreatePackingCaja, CreatePackingPayload } from "../interfaces/packing.interface";
import { packingLineEtiqueta } from "../utils/packingLineLabel";
import { useStaleDataReload } from "@/src/hooks/useStaleDataReload";
import {
  boxesOnlyWith,
  boxesStatus,
  buildCajasPayload,
  boxPieces,
  fillRemaining,
  incompleteLineAdvice,
  lineTotals,
  newPackingBox,
  remainingFor,
  totalPeso,
  type PackingBox,
  type PackingBoxLine,
} from "../utils/packingBoxes";

interface UsePackingStep2FormParams {
  pickingId: number;
  onSuccess: () => void;
  /** El alta pendiente de `PackingForm` (`usePackingPendingCreate`, EC-1082). */
  pendingCreate: PackingPendingCreate;
}

/**
 * Por qué NINGUNA línea tiene pendiente por empacar — solo tiene sentido
 * cuando `rows.length > 0` (un picking sin líneas es un caso aparte, ver
 * `PackingWizardStep2`). Un picking real solo debería caer en una causa
 * (`cantidad_asignada` se fija una sola vez al crear el picking, no se
 * incrementa después), pero `"mixed"` cubre el caso defensivo de que no todas
 * las líneas compartan la misma causa, sin intentar explicar el detalle:
 *
 *  - `"fully-packed"`: hubo asignación (`cantidad_asignada > 0`) y ya se
 *    empacó todo lo asignado (`cantidad_ya_empacada` la agotó).
 *  - `"never-assigned"`: nunca hubo nada que empacar en primer lugar
 *    (`cantidad_asignada === 0`) — típicamente un picking generado ANTES del
 *    rediseño de surtido parcial (24-jul-2026), cuyas líneas nunca recibieron
 *    una asignación real.
 *  - `"mixed"`: las líneas en cero no comparten la misma causa.
 */
export type PackingZeroPendingCause = "fully-packed" | "never-assigned" | "mixed";

/**
 * Body de creación por cajas: el backend deriva `numero_cajas`, `peso_total`
 * y las líneas con su caja a partir de `cajas`, así que no se mandan aparte.
 */
function buildPackingPayload(
  pickingId: number,
  observaciones: string,
  cajas: CreatePackingCaja[],
): CreatePackingPayload {
  const payload: CreatePackingPayload = { picking: pickingId, cajas };
  const obs = observaciones.trim();
  if (obs.length > 0) payload.observaciones = obs;
  return payload;
}

/** Lo pendiente de una línea en piezas enteras (una fracción no se puede empacar). */
const wholePieces = (raw: string) => Math.max(0, Math.floor(Number.parseFloat(raw) || 0));

export function usePackingStep2Form({ pickingId, onSuccess, pendingCreate }: UsePackingStep2FormParams) {
  // ─── Onboarding del picking elegido (pendiente por línea, caché mínima) ────
  // Primero el estado de la recarga tras datos viejos: mientras viaja o si
  // falló, la consulta calla su toast (el aviso ámbar ya lo dice).
  const staleReloadState = useStaleDataReload();
  const { data, dataUpdatedAt, isLoading, isInitialError, isUnavailable, refetch } =
    usePackingOnboarding(pickingId, { silent: staleReloadState.silenceDataToast });

  const rows = useMemo(() => data?.packing_detalle ?? [], [data]);
  const pendingRowsCount = useMemo(
    () => rows.filter((r) => Number.parseFloat(r.cantidad_pendiente_empacar) > 0).length,
    [rows],
  );
  const picking = data?.picking ?? null;

  // Solo se evalúa cuando HAY líneas pero NINGUNA tiene pendiente — un picking
  // sin líneas en absoluto (`rows.length === 0`) es un caso aparte, sin causa
  // que clasificar (ver `PackingWizardStep2`). `safeParseAmount` (mismo
  // utilitario que ya usa `formatExactQuantityValue` en esta vista) en vez de
  // comparar los strings decimales directamente.
  const zeroPendingCause = useMemo<PackingZeroPendingCause | null>(() => {
    if (rows.length === 0 || pendingRowsCount > 0) return null;
    if (rows.every((r) => safeParseAmount(r.cantidad_asignada) === 0)) return "never-assigned";
    if (rows.every((r) => safeParseAmount(r.cantidad_asignada) > 0)) return "fully-packed";
    return "mixed";
  }, [rows, pendingRowsCount]);

  // ─── Encabezado propio de packing (numero_cajas/peso/volumen/observaciones) ─
  const [header, setHeaderState] = useState<PackingHeaderValues>(createEmptyPackingHeaderValues);

  // ─── Cajas del embarque: qué lleva cada una y cuánto pesa ──────────────────
  const [boxes, setBoxesState] = useState<PackingBox[]>(() => [newPackingBox()]);
  const [serverBanner, setServerBanner] = useState<string | null>(null);
  const staleReload = staleReloadState.track(refetch, dataUpdatedAt);
  const { reloadState } = staleReload;
  // Solo lo marcan los cambios del usuario: el autollenado usa `setBoxesState`.
  const [wasEdited, setWasEdited] = useState(false);
  const submitInFlight = useRef(false);

  // Editar el encabezado quita el banner: un error ya corregido no se queda.
  const setHeader = (update: SetStateAction<PackingHeaderValues>) => {
    setHeaderState(update);
    setWasEdited(true);
    if (serverBanner) setServerBanner(null);
  };

  const setBoxes = (update: SetStateAction<PackingBox[]>) => {
    setBoxesState(update);
    setWasEdited(true);
    if (serverBanner) setServerBanner(null);
  };

  // Líneas con pendiente, en la forma que usa el reparto por cajas. En piezas
  // enteras: el embarque no acepta fracciones (nucleo-erp#1814).
  const boxLines = useMemo<PackingBoxLine[]>(
    () =>
      rows
        .map((r) => ({ key: String(r.picking_detalle), pendiente: wholePieces(r.cantidad_pendiente_empacar) }))
        .filter((l) => l.pendiente > 0),
    [rows],
  );

  // Con una sola caja y nada capturado, todo va en ella: el caso común no
  // pide teclear nada. Se repite tras un refetch si la caja sigue vacía.
  useEffect(() => {
    setBoxesState((prev) =>
      prev.length === 1 && boxPieces(prev[0]) === 0 && boxLines.length > 0
        ? fillRemaining(prev, 0, boxLines)
        : prev,
    );
  }, [boxLines]);

  const status = useMemo(() => boxesStatus(boxes, boxLines), [boxes, boxLines]);
  const totals = useMemo(() => lineTotals(boxes, boxLines), [boxes, boxLines]);
  const pesoTotal = totalPeso(boxes);
  const selectedCount = Object.keys(totals).length;
  // Surtidos anteriores a nucleo-erp#1814 pueden traer un pendiente fraccionario
  // (2.5). El backend exige empacar la línea completa con `cajas`, pero ya no
  // acepta fracciones: ese surtido no tiene embarque válido. Se avisa y no se
  // envía (su 400 parecería "dato desactualizado" y recargaría sin fin).
  const fraccionarias = rows
    .filter((row) => {
      const pendiente = Number.parseFloat(row.cantidad_pendiente_empacar) || 0;
      return pendiente > 0 && !Number.isInteger(pendiente);
    })
    .map((row) => ({ etiqueta: packingLineEtiqueta(row), pendiente: row.cantidad_pendiente_empacar }));
  const fraccionariasMensaje =
    fraccionarias.length > 0
      ? `Este surtido no se puede empacar: ${fraccionarias
          .map((linea) => `${linea.etiqueta} tiene ${Number.parseFloat(linea.pendiente)} piezas pendientes`)
          .join("; ")}. Los embarques solo aceptan piezas enteras; hay que corregir el surtido antes de empacarlo.`
      : null;

  const incompletas = rows
    .filter((row) => status.incompletas.includes(String(row.picking_detalle)))
    .map((row) => ({
      etiqueta: packingLineEtiqueta(row),
      falta: remainingFor(boxes, {
        key: String(row.picking_detalle),
        pendiente: wholePieces(row.cantidad_pendiente_empacar),
      }),
      consejo: incompleteLineAdvice(
        selectedCount === 1,
        boxesOnlyWith(boxes, boxLines, String(row.picking_detalle)),
      ),
    }));

  // ─── Recarga de pendientes ──────────────────────────────────────────────────
  // El backend ya dijo que los datos son viejos: no se puede volver a registrar
  // hasta leer los nuevos (`useStaleDataReload`). Las cajas capturadas no se tocan.
  const reloadPending = staleReload.reload;

  // ─── Reparto del error del backend ──────────────────────────────────────────
  const handleServerError = (parsed: ParsedPackingError) => {
    if (parsed.unconfirmed) {
      // Sin respuesta: el embarque pudo registrarse. Lo explica el aviso del
      // envío pendiente (`PendingCreateNotice`), con «Reintentar envío».
      setServerBanner(null);
      return;
    }
    if (parsed.staleData) {
      // Dato desactualizado: NO es un error terminal. Se recargan los
      // pendientes y se avisa de forma informativa.
      setServerBanner(null);
      void reloadPending();
      return;
    }
    staleReload.clear();
    setServerBanner(parsed.formError ?? parsed.messages[0] ?? "Error al registrar el embarque.");
  };

  const { mutateAsync: createPacking, isPending } = useCreatePacking(handleServerError);

  // ─── Construcción de líneas + envío ─────────────────────────────────────────
  const handleSubmit = async () => {
    if (staleReload.isBlocking || pendingCreate.isBlocked) return;
    setServerBanner(null);

    if (fraccionariasMensaje) {
      setServerBanner(null);
      return;
    }
    // El encabezado se valida en el ENVÍO (no vive en TanStack Form como el
    // resto de formularios del proyecto, sino en `useState`, así que no hay
    // validación por campo al teclear). Sin esto, el schema sería solo un
    // tipo y el rechazo llegaría del backend como un 400.
    if (status.excedidas.length > 0) {
      setServerBanner("Hay prendas con más piezas en cajas de las que faltan por empacar. Corrige las marcadas en rojo.");
      return;
    }
    if (status.incompletas.length > 0) {
      setServerBanner("Hay prendas incompletas. Corrige las marcadas antes de registrar.");
      return;
    }
    if (status.cajasVacias.length > 0) {
      setServerBanner(status.cajasVacias.length === 1 ? `La caja ${status.cajasVacias[0]} está vacía: acomoda prendas en ella o quítala.` : `Las cajas ${status.cajasVacias.join(", ")} están vacías: acomoda prendas en ellas o quítalas.`);
      return;
    }
    if (status.cajasSinPeso.length > 0) {
      setServerBanner(status.cajasSinPeso.length === 1 ? `Captura el peso de la caja ${status.cajasSinPeso[0]}.` : `Captura el peso de las cajas ${status.cajasSinPeso.join(", ")}.`);
      return;
    }
    // Cajas y peso salen del reparto, no se teclean aparte.
    const parsedHeader = PackingHeaderSchema.safeParse({
      ...header,
      numero_cajas: String(boxes.length),
      peso_total: pesoTotal === null ? "" : String(pesoTotal),
    });
    if (!parsedHeader.success) {
      setServerBanner(parsedHeader.error.issues[0]?.message ?? "Revisa los datos del embarque.");
      return;
    }

    const cajas = buildCajasPayload(boxes, boxLines);
    if (cajas.every((c) => c.contenido.length === 0)) {
      setServerBanner("Captura al menos una línea con una cantidad mayor a cero.");
      return;
    }

    if (submitInFlight.current) return;
    // La clave y el cuerpo se fijan AQUÍ, una sola vez: un reintento manda
    // exactamente los mismos bytes. Con un envío pendiente no hay otro.
    const submission = pendingCreate.begin(
      buildPackingPayload(pickingId, parsedHeader.data.observaciones, cajas),
      null,
    );
    if (!submission) return;
    submitInFlight.current = true;
    try {
      await createPacking(submission);
      pendingCreate.clear();
      onSuccess();
    } catch (error) {
      // El error ya se repartió en `handleServerError` (banner / aviso stale) y
      // el toast lo emitió la mutación. Sin respuesta, el envío queda
      // pendiente; cualquier otro error no consumió la clave.
      if (isCreateOutcomeUnknown(error)) pendingCreate.markLost();
      else pendingCreate.clear();
    } finally {
      submitInFlight.current = false;
    }
  };

  /** «Reintentar envío» desde el Paso 2: un error definitivo va al banner. */
  const retryPendingCreate = () =>
    void pendingCreate.retry({
      onFailed: (error) => handleServerError(parsePackingError(error)),
    });

  return {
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
    dismissBanner: () => setServerBanner(null),
    reloadState,
    reloadPending,
    dismissReloadNotice: staleReload.clear,
    isPending,
    isBlocked: pendingCreate.isBlocked,
    retryPendingCreate,
    // Sin nada que se pueda registrar, tampoco hay captura que proteger.
    isDirty: wasEdited && !isUnavailable && pendingRowsCount > 0,
    handleSubmit,
  };
}
