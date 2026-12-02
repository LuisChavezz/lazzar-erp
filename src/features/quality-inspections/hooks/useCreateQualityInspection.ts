import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { createQualityInspection } from "../services/actions";
import {
  qualityTotalVersion,
  refreshAfterQualityInspection,
  refreshAfterStaleReception,
} from "../utils/qualityCacheUpdates";
import {
  parseQualityInspectionError,
  type ParsedQualityInspectionError,
} from "../utils/parseQualityInspectionError";
import type { CreateQualityInspectionPayload } from "../interfaces/quality-inspection.interface";

const FALLBACK_ERROR = "Error al registrar la inspección de calidad";

/** Lo usa el diálogo para no cerrarse mientras el POST está en curso. */
export const CREATE_QUALITY_INSPECTION_MUTATION_KEY = ["create-quality-inspection"] as const;

interface UseCreateQualityInspectionOptions {
  onSuccess: () => void;
  /** Recibe el error ya repartido por renglón/campo para pintarlo en el form. */
  onServerError: (parsed: ParsedQualityInspectionError) => void;
}

export const useCreateQualityInspection = ({
  onSuccess,
  onServerError,
}: UseCreateQualityInspectionOptions) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: CREATE_QUALITY_INSPECTION_MUTATION_KEY,
    mutationFn: (payload: CreateQualityInspectionPayload) => createQualityInspection(payload),
    onMutate: () => ({ totalVersion: qualityTotalVersion(queryClient) }),
    onSuccess: async (data, _payload, { totalVersion }) => {
      await refreshAfterQualityInspection(queryClient, totalVersion);
      toast.success(
        `Inspección registrada: ${data.calidad_inspeccion.recepcion_folio} quedó cerrada`,
      );
      onSuccess();
    },
    onError: (error, payload) => {
      const parsed = parseQualityInspectionError(error, payload, FALLBACK_ERROR);
      if (parsed.stale) {
        // La recepción ya no está pendiente: se relee la bandeja para que
        // desaparezca (y el diálogo se cierra desde `onServerError`).
        refreshAfterStaleReception(queryClient);
      }
      toast.error(parsed.message);
      onServerError(parsed);
    },
  });
};
