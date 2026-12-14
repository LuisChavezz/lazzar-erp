/** Pasos del alta de factura de proveedor (`SupplierInvoiceCreateDialog`). */
export type SupplierInvoiceWizardStep = "step-1" | "step-2";

export const SUPPLIER_INVOICE_WIZARD_STEPS: readonly SupplierInvoiceWizardStep[] = [
  "step-1",
  "step-2",
];

export const SUPPLIER_INVOICE_WIZARD_STEP_LABELS: Record<SupplierInvoiceWizardStep, string> = {
  "step-1": "Documento",
  "step-2": "Partidas",
};

/** `id` del aviso del alta pendiente (EC-1098), para `aria-describedby` de los botones que bloquea. */
export const SUPPLIER_INVOICE_PENDING_NOTE_ID = "supplier-invoice-pending-create-note";
