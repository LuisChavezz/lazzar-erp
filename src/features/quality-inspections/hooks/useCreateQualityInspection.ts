import type { RefObject } from "react";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { pendingCreateUnconfirmedMessage } from "@/src/utils/pendingCreateOutcome";
import { createQualityInspection } from "../services/actions";
import {
  qualityTotalVersion,
  refreshAfterPendingQualityInspection,
  refreshAfterQualityInspection,
  refreshAfterStaleReception,
} from "../utils/qualityCacheUpdates";
import {
  parseQualityInspectionError,
  type ParsedQualityInspectionError,
} from "../utils/parseQualityInspectionError";
import type {
  CreateQualityInspectionPayload,
  CreateQualityInspectionResponse,
} from "../interfaces/quality-inspection.interface";

const FALLBACK_ERROR = "Error al registrar la inspección de calidad";

/**
 * Lo usa el diálogo para no cerrarse mientras el POST está en curso. El
 * reenvío de `useQualityInspectionPendingCreate` comparte la llave, así que el
 * candado del formulario y el del diálogo también lo cubren.
 */
export const CREATE_QUALITY_INSPECTION_MUTATION_KEY = ["create-quality-inspection"] as const;

const successMessage = (data: CreateQualityInspectionResponse) =>
  `Inspección registrada: ${data.calidad_inspeccion.recepcion_folio} quedó cerrada`;

/**
 * Lo que respondió «Reintentar envío» con la inspección ya registrada: el
 * backend la devuelve en su estado ACTUAL, y pudo revertirse entre el envío
 * perdido y el reintento (la recepción volvió a En calidad).
 */
export const qualityPendingCreatedMessage = (data: CreateQualityInspectionResponse) =>
  data.calidad_inspeccion.estado === "anulada"
    ? `La inspección de ${data.calidad_inspeccion.recepcion_folio} sí se registró, pero después se revirtió: la recepción volvió a En calidad.`
    : successMessage(data);

/**
 * Avisa de un rechazo DEFINITIVO del alta (del primer envío o de su reenvío) y
 * lo reparte por renglón/campo. Si la recepción ya no está pendiente, relee la
 * bandeja para que desaparezca.
 */
export const reportQualityCreateError = (
  queryClient: QueryClient,
  error: unknown,
  payload: CreateQualityInspectionPayload,
): ParsedQualityInspectionError => {
  const parsed = parseQualityInspectionError(error, payload, FALLBACK_ERROR);
  if (parsed.stale) refreshAfterStaleReception(queryClient);
  toast.error(parsed.message);
  return parsed;
};

/** Lo que recibe la mutación: el envío (clave y cuerpo exactos) y el cuerpo, para repartir sus errores. */
export interface CreateQualityInspectionVariables {
  submission: CreateSubmission;
  payload: CreateQualityInspectionPayload;
}

interface UseCreateQualityInspectionOptions {
  onSuccess: () => void;
  /** Recibe el error ya repartido por renglón/campo para pintarlo en el form. */
  onServerError: (parsed: ParsedQualityInspectionError) => void;
  /** Sin respuesta: el envío queda pendiente (`markLost`). */
  onLost: () => void;
}

/** Primer envío del alta (ver `useQualityInspectionPendingCreate`). */
export const useCreateQualityInspection = ({
  onSuccess,
  onServerError,
  onLost,
}: UseCreateQualityInspectionOptions) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: CREATE_QUALITY_INSPECTION_MUTATION_KEY,
    mutationFn: ({ submission }: CreateQualityInspectionVariables) => createQualityInspection(submission),
    onMutate: () => ({ totalVersion: qualityTotalVersion(queryClient) }),
    onSuccess: async (data, _variables, { totalVersion }) => {
      await refreshAfterQualityInspection(queryClient, totalVersion);
      toast.success(successMessage(data));
      onSuccess();
    },
    onError: (error, { payload }) => {
      // Sin respuesta (o un 5xx), la inspección pudo registrarse: el envío queda
      // pendiente (`markLost` en el formulario) y se resuelve con «Reintentar envío».
      // `markLost` hace la recarga (`refresh` de `useQualityInspectionPendingCreate`).
      if (isCreateOutcomeUnknown(error)) {
        toast.error(pendingCreateUnconfirmedMessage(error, "inspección"));
        onLost();
        return;
      }
      onServerError(reportQualityCreateError(queryClient, error, payload));
    },
  });
};

/**
 * Lo que guarda el envío pendiente: el cuerpo enviado y su recepción, para no
 * repartir el rechazo del reenvío en el formulario de otra (el diálogo se pudo
 * cerrar y reabrir con otra fila).
 */
export interface QualityPendingMeta {
  payload: CreateQualityInspectionPayload;
  /** `id` de la recepción. */
  source: number;
  folio: string;
}

/** El formulario montado: su recepción y su reparto de errores. */
export interface QualityRetryTarget {
  source: number;
  apply: (parsed: ParsedQualityInspectionError) => void;
}

/**
 * La inspección PENDIENTE (`usePendingCreate`, como la recepción, EC-1098):
 * vive en la bandeja de Calidad, fuera del diálogo, así que cerrarlo y volver a
 * abrirlo no la borra. «Reintentar envío» reenvía el mismo cuerpo con la misma
 * clave y responde la inspección ya registrada (`200`, como el alta). Solo se
 * cierra el diálogo de ESA recepción (`QualityInspectionDialog`).
 */
export const useQualityInspectionPendingCreate = ({
  retryTargetRef,
}: {
  /** Lo registra `QualityInspectionForm` mientras está montado. */
  retryTargetRef?: RefObject<QualityRetryTarget | null>;
} = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<CreateQualityInspectionResponse, QualityPendingMeta>({
    mutationKey: CREATE_QUALITY_INSPECTION_MUTATION_KEY,
    documento: "inspección",
    send: createQualityInspection,
    refresh: () => refreshAfterPendingQualityInspection(queryClient),
    onCreated: (data) => {
      refreshAfterPendingQualityInspection(queryClient);
      if (data.calidad_inspeccion.estado === "anulada") toast.error(qualityPendingCreatedMessage(data));
      else toast.success(qualityPendingCreatedMessage(data));
    },
    // Un rechazo del reenvío (un `400`: la clave no se consumió). Con el
    // formulario de ESA recepción montado, como el alta normal (incluido el
    // cierre si ya no está pendiente); si no, solo el toast.
    onFailed: (error, { payload, source }) => {
      const parsed = reportQualityCreateError(queryClient, error, payload);
      const target = retryTargetRef?.current;
      if (target && target.source === source) target.apply(parsed);
    },
    // Sin `onDone`: el reintento puede salir de la lista o del diálogo de OTRA
    // recepción, que no se deben cerrar. Quien llama a `retry()` decide con su
    // resultado (ver `QualityInspectionDialog`).
  });
};

export type QualityInspectionPendingCreate = PendingCreate<CreateQualityInspectionResponse, QualityPendingMeta>;
