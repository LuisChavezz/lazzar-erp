/** Pasos del alta de pago (`PaymentCreateDialog`). */
export type PaymentWizardStep = "step-1" | "step-2";

export const PAYMENT_WIZARD_STEPS: readonly PaymentWizardStep[] = ["step-1", "step-2"];

export const PAYMENT_WIZARD_STEP_LABELS: Record<PaymentWizardStep, string> = {
  "step-1": "Cuentas",
  "step-2": "Pago",
};
