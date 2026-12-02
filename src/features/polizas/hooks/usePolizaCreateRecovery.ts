"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLostResponseCheck } from "@/src/hooks/useLostResponseCheck";
import type { CreatePolizaPayload, Poliza } from "../interfaces/poliza.interface";
import { findSubmittedDraft, type SubmittedDraftBaseline } from "../utils/findSubmittedDraft";
import { rereadPolizasAfterLostResponse } from "./polizaQueryCache";

/** Qué dijo la relectura tras un alta sin respuesta. */
export type PolizaCreateCheckOutcome = "saved" | "absent" | "unknown";

const savedMessage = (poliza: Poliza, hasActiveFilters: boolean) =>
  `La póliza ${poliza.folio || `#${poliza.id}`} sí se guardó como borrador, aunque no llegó la respuesta del servidor. No la vuelvas a enviar: cierra este formulario.${
    hasActiveFilters
      ? " Los filtros de fecha del listado pueden ocultarla: quítalos para verla."
      : ""
  }`;

/**
 * Lo que queda de un alta que se quedó SIN RESPUESTA. Vive en `PolizaList` y no
 * en el formulario, que se desmonta al cerrarse: así cerrar y volver a abrir
 * "+ Nueva póliza" no se salta el bloqueo.
 *
 * - `check(payload, baseline)`: relee la lista COMPLETA (sin filtros) y busca ahí
 *   el borrador enviado (`findSubmittedDraft`, con los borradores del usuario
 *   que ya existían antes del `POST` como línea base). Si está, el formulario sigue
 *   bloqueado y dice que se guardó (`savedMessage`); si la lista respondió y no
 *   está, se desbloquea; si la relectura falla, bloquea hasta "Volver a
 *   consultar" (`useLostResponseCheck`), también en un formulario nuevo.
 * - `clearSaved()`: al cerrar el formulario. Otro formulario es otra póliza;
 *   una relectura FALLIDA sí sigue bloqueándolo.
 */
export const usePolizaCreateRecovery = (hasActiveFilters: boolean) => {
  const queryClient = useQueryClient();
  const lostResponse = useLostResponseCheck();
  const [saved, setSaved] = useState<Poliza | null>(null);

  const check = async (
    payload: CreatePolizaPayload,
    baseline: SubmittedDraftBaseline,
  ): Promise<PolizaCreateCheckOutcome> => {
    let outcome: PolizaCreateCheckOutcome = "unknown";
    await lostResponse.check(async () => {
      const polizas = await rereadPolizasAfterLostResponse(queryClient);
      const match = findSubmittedDraft(polizas, payload, baseline) ?? null;
      setSaved(match);
      outcome = match ? "saved" : "absent";
    });
    return outcome;
  };

  return {
    /** No se puede enviar: relectura en curso o fallida, o la póliza sí se guardó. */
    isBlocked: lostResponse.isBlocked || lostResponse.isChecking || saved !== null,
    /** La relectura falló: "Volver a consultar". */
    readFailed: lostResponse.isBlocked,
    isChecking: lostResponse.isChecking,
    retry: lostResponse.retry,
    savedMessage: saved ? savedMessage(saved, hasActiveFilters) : null,
    check,
    clearSaved: () => setSaved(null),
  };
};

export type PolizaCreateRecovery = ReturnType<typeof usePolizaCreateRecovery>;
