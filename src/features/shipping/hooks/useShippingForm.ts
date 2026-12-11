"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import toast from "react-hot-toast";
import { useStaleDataReload } from "@/src/hooks/useStaleDataReload";
import { useLostResponseCheck } from "@/src/hooks/useLostResponseCheck";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { getShippingOnboarding } from "../services/actions";
import {
  isStaleShipmentAttempt,
  shipmentAttemptOutcome,
  shipmentAttemptToast,
} from "../utils/shipmentAttemptOutcome";
import { invalidateAfterShipmentCreation } from "../utils/invalidateAfterShipmentCreation";
import { useShippingOnboarding } from "./useShippingOnboarding";
import { useCreateShipping, type ParsedShipmentError } from "./useCreateShipping";
import {
  CreateShipmentPayloadSchema,
  type CreateShipmentPayloadValues,
  type ShipmentPaqueteria,
  type ShipmentTipoEnvio,
} from "../schemas/shipping.schema";
import type { CreateShipmentDetalleLine } from "../interfaces/shipping.interface";
import type { ShipmentOnboardingLine } from "../interfaces/shipping-onboarding.interface";

interface UseShippingFormParams {
  /** Se invoca tras registrar el despacho correctamente (cierra el diálogo). */
  onSuccess: () => void;
}

/**
 * Estado de la captura de despacho: packing elegido + casillas por línea.
 *
 * A diferencia de `usePackingStep2Form`/`usePickingStep2Form` aquí NO hay
 * aritmética de cantidades: despachar es binario por línea, así que la
 * captura es un conjunto de ids marcados y el "clamp" equivalente es
 * simplemente descartar los que dejaron de estar disponibles.
 */
export function useShippingForm({ onSuccess }: UseShippingFormParams) {
  const [selectedPackingId, setSelectedPackingId] = useState<number | null>(null);
  // El embarque elegido AHORA, para que una comprobación tardía sepa si el
  // formulario sigue en el embarque que comprobó (EC-1087).
  const selectedPackingRef = useRef<number | null>(null);
  selectedPackingRef.current = selectedPackingId;
  const [serverBanner, setServerBanner] = useState<string | null>(null);
  const [guia, setGuiaState] = useState("");
  // Cómo sale: por paquetería (paquetería + guía obligatorias) o local (chofer
  // obligatorio). Sin estos datos el envío no sale.
  const [tipoEnvio, setTipoEnvioState] = useState<ShipmentTipoEnvio>("PAQUETERIA");
  const [paqueteria, setPaqueteriaState] = useState<ShipmentPaqueteria | null>(null);
  const [paqueteriaOtra, setPaqueteriaOtraState] = useState("");
  const [guiasPorCaja, setGuiasPorCajaState] = useState<Record<number, string>>({});
  const [chofer, setChoferState] = useState<number | null>(null);
  const submitInFlight = useRef(false);
  /**
   * El último envío cuya respuesta no llegó (EC-1087): el despacho no lleva
   * `Idempotency-Key`, así que pudo registrarse. Se conserva mientras siga en
   * duda, para que un 400 "ya fue despachado" posterior se explique como ese
   * intento y no como "otro registro".
   */
  const unconfirmedAttempt = useRef<{ id: number; packing: number; folio: string; lines: number[] } | null>(
    null,
  );
  const attemptCounter = useRef(0);
  // Para descartar el resultado de una comprobación que llega tarde: el
  // formulario ya se cerró o cambió de embarque (EC-1087).
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);
  const queryClient = useQueryClient();
  const [staleFromOwnAttempt, setStaleFromOwnAttempt] = useState(false);
  // Comprobación tras una respuesta perdida: bloquea el registro mientras se
  // relee el embarque, y si la relectura falla, hasta reintentarla.
  const lostResponse = useLostResponseCheck();

  // Onboarding con alcance al packing elegido (elegibilidad por línea, caché
  // mínima). Con `selectedPackingId` en `null` no consulta: el selector busca
  // en `packings/selector/` (ver `useShippingOnboarding`).
  // Primero el estado de la recarga tras datos viejos: mientras viaja o si
  // falló, la consulta calla su toast (el aviso ámbar ya lo dice).
  const staleReloadState = useStaleDataReload();
  const {
    data,
    dataUpdatedAt,
    isLoading,
    isInitialError,
    isUnavailable,
    unavailableMessage,
    error,
    refetch,
    isFetching,
  } = useShippingOnboarding(selectedPackingId, { silent: staleReloadState.silenceDataToast });
  // Recarga tras un rechazo por datos viejos: bloquea el registro hasta leer
  // los datos nuevos y no dice que se actualizaron si la lectura falló.
  const staleReload = staleReloadState.track(refetch, dataUpdatedAt);

  const packing = data?.packing ?? null;
  const rows: ShipmentOnboardingLine[] = selectedPackingId ? data?.despacho_detalle ?? [] : [];

  const embarque = selectedPackingId ? data?.embarque ?? null : null;

  // `useMemo` (no derivación suelta): es dependencia del efecto de
  // reconciliación y debe cambiar solo cuando cambian `data` o el packing
  // elegido —React Query hace structural sharing de `data`—, no en cada render.
  const availableIds = useMemo(
    () =>
      new Set(
        (selectedPackingId ? data?.despacho_detalle ?? [] : [])
          .filter((row) => row.disponible_para_despacho)
          .map((row) => row.packing_detalle),
      ),
    [data, selectedPackingId],
  );
  const availableRowsCount = availableIds.size;
  const alreadyShippedCount = rows.filter((row) => row.ya_despachado).length;

  // El packing ya confirmó qué va en cada caja y el envío no lo revalida:
  // sale TODO lo disponible, sin casillas. Tras un refetch, `availableIds`
  // ya excluye lo que despachó otro registro.
  const effectiveCheckedIds = availableIds;

  // Volver a hacer clic en el packing YA elegido no hace nada.
  // `null` = volver al selector ("Cambiar").
  const selectPacking = (packingId: number | null) => {
    if (packingId === selectedPackingId) return;
    setSelectedPackingId(packingId);
    // La guía es de un embarque concreto: arrastrarla al siguiente lo
    // registraría con una guía ajena y sin la confirmación de "sin guía".
    setGuiaState("");
    setPaqueteriaState(null);
    setPaqueteriaOtraState("");
    setGuiasPorCajaState({});
    setChoferState(null);
    setServerBanner(null);
    setStaleFromOwnAttempt(false);
    staleReload.clear();
  };

  const setTipoEnvio = (value: ShipmentTipoEnvio) => {
    setTipoEnvioState(value);
    if (serverBanner) setServerBanner(null);
  };
  const setPaqueteria = (value: ShipmentPaqueteria) => {
    setPaqueteriaState(value);
    if (serverBanner) setServerBanner(null);
  };
  const setPaqueteriaOtra = (value: string) => {
    setPaqueteriaOtraState(value);
    if (serverBanner) setServerBanner(null);
  };
  const setChofer = (value: number) => {
    setChoferState(value);
    if (serverBanner) setServerBanner(null);
  };

  const setGuiaCaja = (caja: number, value: string) => {
    setGuiasPorCajaState((prev) => ({ ...prev, [caja]: value }));
    if (serverBanner) setServerBanner(null);
  };

  /**
   * Cajas que salen (las de las líneas disponibles), por número. Con más de
   * una, cada caja lleva su propia guía (nucleo-erp#1613).
   */
  const cajasMap = new Map<number, number | null>();
  for (const row of rows) {
    if (!row.disponible_para_despacho || row.caja === null) continue;
    if (!effectiveCheckedIds.has(row.packing_detalle)) continue;
    cajasMap.set(row.caja, row.caja_numero);
  }
  const cajasEnvio = [...cajasMap.entries()]
    .map(([caja, numero]) => ({ caja, numero }))
    .sort((a, b) => (a.numero ?? a.caja) - (b.numero ?? b.caja));
  const guiaPorCaja = tipoEnvio === "PAQUETERIA" && cajasEnvio.length > 1;
  const guiasCapturadas = cajasEnvio.map((c) => (guiasPorCaja[c.caja] ?? "").trim());
  const guiasRepetidas =
    new Set(guiasCapturadas.filter(Boolean)).size < guiasCapturadas.filter(Boolean).length;

  /** Lo que falta para poder registrar (null = listo). Un solo mensaje, en orden. */
  let transporteFaltante: string | null = null;
  if (tipoEnvio === "PAQUETERIA") {
    if (!paqueteria) transporteFaltante = "Elige la paquetería";
    else if (paqueteria === "OTRA" && !paqueteriaOtra.trim())
      transporteFaltante = "Escribe el nombre de la paquetería";
    else if (guiaPorCaja) {
      const sinGuia = cajasEnvio.find((_, i) => !guiasCapturadas[i]);
      if (sinGuia) transporteFaltante = `Captura la guía de la caja ${sinGuia.numero ?? ""}`.trim();
      else if (guiasRepetidas) transporteFaltante = "Cada caja necesita una guía distinta";
    } else if (!guia.trim()) transporteFaltante = "Captura la guía";
  } else if (chofer === null) {
    transporteFaltante = "Elige el chofer que lo lleva";
  }

  const setGuia = (value: string) => {
    setGuiaState(value);
    if (serverBanner) setServerBanner(null);
  };

  // Se cuenta recorriendo `rows`, NO el tamaño de `checkedIds`: tras un
  // refetch una línea puede desaparecer o volverse no disponible y dejar su id
  // huérfano en el conjunto. Contando el conjunto, el botón "Registrar"
  // quedaría habilitado por una línea que ya no se puede despachar, y
  // `buildLines` —que sí recorre `rows`— devolvería menos (o nada), sin nada
  // visible que corregir. Mismo criterio que `usePackingStep2Form`.
  const selectedCount = rows.filter(
    (row) => row.disponible_para_despacho && effectiveCheckedIds.has(row.packing_detalle),
  ).length;

  // ─── Reparto del error del backend ────────────────────────────────────────
  const handleServerError = (parsed: ParsedShipmentError) => {
    if (parsed.staleData) {
      // Dato desactualizado: NO es un error terminal. Se recarga la
      // elegibilidad por línea (la casilla afectada quedará deshabilitada y
      // marcada como "Ya enviada") y se avisa de forma informativa. Tras un
      // envío sin respuesta en este diálogo, lo "ya enviado" es ese intento.
      setStaleFromOwnAttempt(unconfirmedAttempt.current?.packing === selectedPackingId);
      setServerBanner(null);
      void staleReload.reload();
      return;
    }
    staleReload.clear();
    setServerBanner(parsed.formError ?? parsed.messages[0] ?? "Error al registrar el envío.");
  };

  const { mutateAsync: createShipment, isPending } = useCreateShipping(handleServerError, {
    hadUnconfirmedAttempt: () => unconfirmedAttempt.current?.packing === selectedPackingId,
  });

  /**
   * Relee el embarque tras un envío sin respuesta y dice qué pasó (EC-1087).
   * Lee por el servicio, no por la consulta que observa el diálogo: un 400
   * `packing` (el embarque ya salió completo) cambiaría el diálogo por "ya no
   * está disponible" antes de poder decir que el envío sí se registró.
   */
  const verifyUnconfirmedAttempt = async () => {
    const attempt = unconfirmedAttempt.current;
    if (!attempt) return;
    let lines: Awaited<ReturnType<typeof getShippingOnboarding>>["despacho_detalle"] | null;
    try {
      lines = (await getShippingOnboarding(attempt.packing)).despacho_detalle;
    } catch (error) {
      // 400 `packing`: el embarque ya no es candidato. No basta para afirmar
      // que el envío salió (pudo retenerse o cancelarse el pedido).
      if (isAxiosError(error) && error.response?.status === 400) lines = null;
      else throw error;
    }
    const outcome = shipmentAttemptOutcome(lines, attempt.lines);
    const message = shipmentAttemptToast(outcome, attempt.folio);
    // Resultado tardío: el diálogo ya se cerró, o se eligió otro embarque, o
    // hubo otro intento. Solo se avisa (con el folio) y se releen los envíos;
    // nada de `onSuccess` ni de estado de un formulario que ya es otro.
    const isStale = isStaleShipmentAttempt({
      isMounted: isMounted.current,
      attempt,
      currentAttemptId: unconfirmedAttempt.current?.id,
      selectedPackingId: selectedPackingRef.current,
    });
    if (isStale) {
      if (outcome === "registered") toast.success(message);
      else toast(message, { icon: "⚠️" });
      void invalidateAfterShipmentCreation(queryClient);
      return;
    }
    if (outcome === "registered") {
      unconfirmedAttempt.current = null;
      setServerBanner(null);
      toast.success(message);
      onSuccess();
      return;
    }
    if (outcome === "unconfirmed") {
      // El embarque ya no se puede enviar: el diálogo lo dirá al releerlo.
      setServerBanner(message);
      void refetch();
      return;
    }
    // Sigue pendiente. Se conserva el intento: el servidor aún pudo estar
    // procesándolo, y un "ya fue despachado" posterior sería ese intento.
    setServerBanner(
      "La respuesta no llegó, pero las líneas de este envío siguen pendientes: no se registró. Puedes volver a registrarlo.",
    );
    void refetch();
  };

  /**
   * Líneas a enviar. Se recorren las FILAS (no el conjunto de marcados), así
   * que el orden es el del onboarding y —al haber una fila por
   * `packing_detalle`— no puede repetirse un id. El `seen` es una salvaguarda
   * extra: el backend NO valida duplicados (enviar dos veces la misma línea
   * crea dos `DespachoDetalle`), así que ni siquiera una respuesta con filas
   * repetidas debe poder generar líneas dobles.
   */
  const buildLines = (): CreateShipmentDetalleLine[] => {
    const seen = new Set<number>();
    const lines: CreateShipmentDetalleLine[] = [];
    for (const row of rows) {
      if (!row.disponible_para_despacho) continue;
      if (!effectiveCheckedIds.has(row.packing_detalle)) continue;
      if (seen.has(row.packing_detalle)) continue;
      seen.add(row.packing_detalle);
      lines.push({ packing_detalle: row.packing_detalle });
    }
    return lines;
  };

  /** Valida y arma el body; ante un problema deja el banner y devuelve `null`. */
  const buildPayload = (): CreateShipmentPayloadValues | null => {
    if (!selectedPackingId) {
      setServerBanner("Selecciona un embarque para enviar.");
      return null;
    }

    const lines = buildLines();
    if (lines.length === 0) {
      setServerBanner("Marca al menos una línea para enviar.");
      return null;
    }

    if (transporteFaltante) {
      setServerBanner(`${transporteFaltante} para que el envío pueda salir.`);
      return null;
    }

    // Se envía la SALIDA del parseo, no el objeto original: `z.object`
    // descarta claves desconocidas, así que `envio` no puede colarse (ver
    // `CreateShipmentPayloadSchema`). La guía solo aplica a paquetería.
    const trimmedGuia = tipoEnvio === "PAQUETERIA" && !guiaPorCaja ? guia.trim() : "";
    const transporte =
      tipoEnvio === "PAQUETERIA"
        ? {
            tipo_envio: tipoEnvio,
            paqueteria: paqueteria ?? undefined,
            ...(paqueteria === "OTRA" ? { paqueteria_otra: paqueteriaOtra.trim() } : {}),
            ...(guiaPorCaja
              ? { guias: cajasEnvio.map((c, i) => ({ caja: c.caja, guia: guiasCapturadas[i] })) }
              : {}),
          }
        : { tipo_envio: tipoEnvio, chofer: chofer ?? undefined };
    const parsed = CreateShipmentPayloadSchema.safeParse({
      packing: selectedPackingId,
      despacho_detalle: lines,
      ...(trimmedGuia.length > 0 ? { guia: trimmedGuia } : {}),
      ...transporte,
    });
    if (!parsed.success) {
      setServerBanner(parsed.error.issues[0]?.message ?? "Revisa los datos del envío.");
      return null;
    }
    return parsed.data;
  };

  const send = async (payload: CreateShipmentPayloadValues) => {
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    try {
      await createShipment(payload);
      unconfirmedAttempt.current = null;
      onSuccess();
    } catch (error) {
      // El error ya se repartió en `handleServerError` (banner / aviso stale) y
      // el toast lo emitió la mutación. Sin respuesta legible, se comprueba si
      // el envío se registró antes de dejar reintentar (EC-1087).
      if (isCreateOutcomeUnknown(error)) {
        attemptCounter.current += 1;
        unconfirmedAttempt.current = {
          id: attemptCounter.current,
          packing: payload.packing,
          folio: packing?.folio ?? `#${payload.packing}`,
          lines: payload.despacho_detalle.map((line) => line.packing_detalle),
        };
        void lostResponse.check(verifyUnconfirmedAttempt);
      }
    } finally {
      submitInFlight.current = false;
    }
  };

  const handleSubmit = async () => {
    if (staleReload.isBlocking || lostResponse.isChecking || lostResponse.isBlocked) return;
    setServerBanner(null);
    const payload = buildPayload();
    if (!payload) return;
    await send(payload);
  };

  return {
    selectedPackingId,
    selectPacking,
    packing,
    rows,
    availableRowsCount,
    alreadyShippedCount,
    embarque,
    selectedCount,
    isLoading,
    isInitialError,
    isUnavailable,
    unavailableMessage,
    error,
    refetch,
    isFetching,
    serverBanner,
    dismissBanner: () => setServerBanner(null),
    reloadState: staleReload.reloadState,
    staleFromOwnAttempt,
    isVerifyingAttempt: lostResponse.isChecking,
    isVerifyAttemptBlocked: lostResponse.isBlocked,
    retryVerifyAttempt: lostResponse.retry,
    isReloadBlocking: staleReload.isBlocking,
    reloadData: staleReload.reload,
    dismissReloadNotice: staleReload.clear,
    guia,
    setGuia,
    tipoEnvio,
    setTipoEnvio,
    paqueteria,
    setPaqueteria,
    paqueteriaOtra,
    setPaqueteriaOtra,
    cajasEnvio,
    guiaPorCaja,
    guiasPorCaja,
    setGuiaCaja,
    chofer,
    setChofer,
    choferes: data?.choferes ?? [],
    transporteFaltante,
    isPending,
    handleSubmit,
  };
}

/** Nombre del producto/variante de una línea candidata, para mostrar en la tabla. */
export function shipmentLineProductoNombre(row: ShipmentOnboardingLine): string {
  return row.producto_variante_nombre ?? row.producto_nombre ?? "—";
}
