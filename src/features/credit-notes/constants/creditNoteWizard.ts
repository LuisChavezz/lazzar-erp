/** Pasos del alta de nota de crédito (`CreditNoteCreateDialog`). */
export type CreditNoteWizardStep = "step-1" | "step-2";

export const CREDIT_NOTE_WIZARD_STEPS: readonly CreditNoteWizardStep[] = ["step-1", "step-2"];

export const CREDIT_NOTE_WIZARD_STEP_LABELS: Record<CreditNoteWizardStep, string> = {
  "step-1": "Factura",
  "step-2": "Importes",
};
