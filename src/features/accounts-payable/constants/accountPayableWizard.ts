/** Pasos del alta manual de CxP (`RegisterAccountPayableDialog`). */
export type AccountPayableWizardStep = "step-1" | "step-2";

export const ACCOUNT_PAYABLE_WIZARD_STEPS: readonly AccountPayableWizardStep[] = [
  "step-1",
  "step-2",
];

export const ACCOUNT_PAYABLE_WIZARD_STEP_LABELS: Record<AccountPayableWizardStep, string> = {
  "step-1": "Factura",
  "step-2": "Datos",
};
