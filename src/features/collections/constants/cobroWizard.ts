/** Pasos del alta de cobro (`CobroCreateDialog`). */
export type CobroWizardStep = "step-1" | "step-2";

export const COBRO_WIZARD_STEPS: readonly CobroWizardStep[] = ["step-1", "step-2"];

export const COBRO_WIZARD_STEP_LABELS: Record<CobroWizardStep, string> = {
  "step-1": "Facturas",
  "step-2": "Cobro",
};
