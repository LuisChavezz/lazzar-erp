"use client";

import { useRef, useState } from "react";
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
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { SUPPLIER_INVOICE_PENDING_NOTE_ID } from "../constants/supplierInvoiceWizard";
import {
  applySupplierInvoiceRetryFailure,
  type SupplierInvoicePendingCreate,
  type SupplierInvoiceRetryTarget,
} from "../hooks/useCreateSupplierInvoice";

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
  pendingCreate,
}: {
  currentStep: SupplierInvoiceWizardStep;
  goToStep: (step: SupplierInvoiceWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  onCreated: (factura: FacturaProveedor) => void;
  /** El alta pendiente (`useSupplierInvoicePendingCreate`), de la lista. */
  pendingCreate: SupplierInvoicePendingCreate;
}) {
  // El formulario montado se registra aquí: el rechazo de "Reintentar envío"
  // (un `400`, la clave no se consumió) se reparte en él si es de la misma
  // recepción; si no, queda el toast del `onFailed` del hook (EC-1098).
  const retryTargetRef = useRef<SupplierInvoiceRetryTarget | null>(null);
  const retryPendingCreate = () =>
    void pendingCreate.retry({
      onFailed: (error, meta) => applySupplierInvoiceRetryFailure(retryTargetRef.current, error, meta),
    });
  // Con un alta sin respuesta no se registra otra factura: el aviso y
  // "Reintentar envío" salen en los dos pasos (al reabrir el diálogo, el
  // asistente arranca en el Paso 1).
  const notice = pendingCreate.isBlocked && (
    <PendingCreateNotice
      id={SUPPLIER_INVOICE_PENDING_NOTE_ID}
      documento="factura de proveedor"
      isRetrying={pendingCreate.isRetrying}
      lastAttempt={pendingCreate.lastAttempt}
      hint={pendingCreate.hint}
      onRetry={retryPendingCreate}
    />
  );
  const [documento, setDocumento] = useState<SupplierInvoiceDocumento>(
    EMPTY_SUPPLIER_INVOICE_DOCUMENTO,
  );

  if (currentStep === "step-2" && canContinueFromDocumentStep(documento)) {
    return (
      <div className="flex flex-col gap-4">
        {notice}
        <SupplierInvoiceForm
          oc={documento.oc}
          recepcion={documento.recepcion}
          onBack={() => goToStep("step-1")}
          onSuccess={onCreated}
          submitLockRef={submitLockRef}
          pendingCreate={pendingCreate}
          retryTargetRef={retryTargetRef}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {notice}
      <SupplierInvoiceDocumentStep
        documento={documento}
        onChange={setDocumento}
        onContinue={() => goToStep("step-2")}
      />
    </div>
  );
}
