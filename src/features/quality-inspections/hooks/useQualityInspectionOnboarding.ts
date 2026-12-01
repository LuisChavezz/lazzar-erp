import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getQualityInspectionOnboarding } from "../services/actions";
import type { QualityInspectionOnboardingData } from "../interfaces/quality-inspection.interface";

export const QUALITY_INSPECTION_ONBOARDING_KEY = ["quality-inspection-onboarding"] as const;

/** Un refetch fallido (p. ej. tras inspeccionar) conserva la bandeja y avisa por toast. */
export const useQualityInspectionOnboarding = () =>
  useGuardedQuery<QualityInspectionOnboardingData>(
    {
      queryKey: QUALITY_INSPECTION_ONBOARDING_KEY,
      queryFn: () => getQualityInspectionOnboarding(),
    },
    { toastId: "quality-inspection-onboarding-refetch-error" },
  );
