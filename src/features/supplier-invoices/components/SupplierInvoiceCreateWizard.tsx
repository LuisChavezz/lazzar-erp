"use client";

import { useState } from "react";
import type { RefObject } from "react";
import type { FacturaProveedor } from "../interfaces/supplier-invoice.interface";
import type { SupplierInvoiceWizardStep } from "../constants/supplierInvoiceWizard";
import {
  EMPTY_SUPPLIER_INVOICE_DOCUMENTO,
  canContinueFromDocumentStep,
  type SupplierInvoiceDocumento,
} from "../utils/supplierInvoiceDocument";
import { SupplierInvoiceDocumentStep } from "./SupplierInvoiceDocumentStep";
import SupplierInvoiceForm from "./SupplierInvoiceForm";

/**
 * Contenido del asistente de alta de factura de proveedor. El documento (OC y
 * recepción) vive aquí y se conserva al regresar al Paso 1; el Paso 2 se monta
 * solo mientras está en curso, así que regresar descarta lo capturado en él.
 */
export function SupplierInvoiceCreateWizard({
  currentStep,
  goToStep,
  submitLockRef,
  onCreated,
}: {
  currentStep: SupplierInvoiceWizardStep;
  goToStep: (step: SupplierInvoiceWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  onCreated: (factura: FacturaProveedor) => void;
}) {
  const [documento, setDocumento] = useState<SupplierInvoiceDocumento>(
    EMPTY_SUPPLIER_INVOICE_DOCUMENTO,
  );

  if (currentStep === "step-2" && canContinueFromDocumentStep(documento)) {
    return (
      <SupplierInvoiceForm
        oc={documento.oc}
        recepcion={documento.recepcion}
        onBack={() => goToStep("step-1")}
        onSuccess={onCreated}
        submitLockRef={submitLockRef}
      />
    );
  }
  return (
    <SupplierInvoiceDocumentStep
      documento={documento}
      onChange={setDocumento}
      onContinue={() => goToStep("step-2")}
    />
  );
}
