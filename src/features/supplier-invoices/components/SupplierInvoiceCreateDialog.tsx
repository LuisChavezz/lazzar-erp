"use client";

import { Dialog } from "@radix-ui/themes";
import { StepWizardDialog } from "@/src/components/StepWizardDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { FacturaProveedorIcon } from "@/src/components/Icons";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import type { FacturaProveedor } from "../interfaces/supplier-invoice.interface";
import {
  SUPPLIER_INVOICE_WIZARD_STEPS,
  SUPPLIER_INVOICE_WIZARD_STEP_LABELS,
} from "../constants/supplierInvoiceWizard";
import {
  createSupplierInvoiceMutationKey,
  type SupplierInvoicePendingCreate,
} from "../hooks/useCreateSupplierInvoice";
import { SupplierInvoiceCreateWizard } from "./SupplierInvoiceCreateWizard";

interface SupplierInvoiceCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Recibe la factura recién creada (respuesta del POST). */
  onCreated: (factura: FacturaProveedor) => void;
  /**
   * El alta pendiente (`useSupplierInvoicePendingCreate`): vive en la lista, así
   * que cerrar y volver a abrir el diálogo no la borra (EC-1098).
   */
  pendingCreate: SupplierInvoicePendingCreate;
}

/**
 * Alta de factura de proveedor como asistente de dos pasos, en el formato del
 * alta de factura (`StepWizardDialog`):
 *  1. "Documento": la orden de compra y su recepción.
 *  2. "Partidas": datos de la factura, partidas y totales derivados; guardar
 *     borrador o registrar.
 *
 * Mientras el alta viaja el diálogo no se cierra (candado del envío y mutación
 * en vuelo) y el doble clic no crea dos facturas.
 */
export function SupplierInvoiceCreateDialog({
  open,
  onOpenChange,
  onCreated,
  pendingCreate,
}: SupplierInvoiceCreateDialogProps) {
  return (
    <StepWizardDialog
      title={
        <DialogHeader
          title="Nueva Factura de Proveedor"
          subtitle="Factura de mercancía recibida contra una orden de compra"
          statusColor="indigo"
          icon={FacturaProveedorIcon}
        />
      }
      open={open}
      onOpenChange={onOpenChange}
      maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
      trigger={
        <Button variant="primary" rounded="full" className="hover:scale-105 active:scale-95">
          + Nueva factura
        </Button>
      }
      steps={SUPPLIER_INVOICE_WIZARD_STEPS}
      labels={SUPPLIER_INVOICE_WIZARD_STEP_LABELS}
      submitMutationKey={createSupplierInvoiceMutationKey}
      // Solo para lectores de pantalla: sin descripción, Radix avisa en la consola.
      intro={
        <Dialog.Description className="sr-only">
          Elige la orden de compra y la recepción, y captura la factura del proveedor.
        </Dialog.Description>
      }
    >
      {(wizard) => <SupplierInvoiceCreateWizard {...wizard} onCreated={onCreated} pendingCreate={pendingCreate} />}
    </StepWizardDialog>
  );
}
