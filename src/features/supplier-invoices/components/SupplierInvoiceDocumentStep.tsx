"use client";

import { useState } from "react";
import { Button } from "@/src/components/Button";
import { FormInput } from "@/src/components/FormInput";
import { COMPACT_FIELD_CLS, READ_ONLY_INPUT_CLS } from "@/src/constants/formStyles";
import {
  canContinueFromDocumentStep,
  withOc,
  withRecepcion,
  type SupplierInvoiceDocumento,
} from "../utils/supplierInvoiceDocument";
import { ocFolioLabel } from "../utils/supplierInvoiceLabels";
import { PurchaseOrderSelectorDialog } from "./PurchaseOrderSelectorDialog";
import { ReceptionSelectorDialog } from "./ReceptionSelectorDialog";

interface SupplierInvoiceDocumentStepProps {
  documento: SupplierInvoiceDocumento;
  onChange: (documento: SupplierInvoiceDocumento) => void;
  onContinue: () => void;
}

/**
 * Paso 1 ("Documento") del alta de factura de proveedor: la orden de compra y,
 * de ella, la recepción que la factura cubre. Cambiar la OC vacía la recepción
 * (`withOc`). Los selectores son los de siempre: la OC se busca en el servidor
 * y la elegida queda fija arriba; la recepción sale del detalle de la OC.
 */
export function SupplierInvoiceDocumentStep({
  documento,
  onChange,
  onContinue,
}: SupplierInvoiceDocumentStepProps) {
  const [isOcPickerOpen, setIsOcPickerOpen] = useState(false);
  const [isRecepcionPickerOpen, setIsRecepcionPickerOpen] = useState(false);
  const { oc, recepcion } = documento;
  const ocLabel = oc ? ocFolioLabel({ oc: oc.id, oc_folio: oc.folio }) : "";

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-3">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
            Orden de compra
          </p>
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 px-4 py-3">
            <div className="min-w-0">
              {oc ? (
                <>
                  <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">
                    {ocLabel}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {oc.proveedor_nombre || "Sin proveedor"}
                    {oc.moneda_codigo ? ` · ${oc.moneda_codigo}` : ""}
                  </p>
                </>
              ) : (
                <p className="text-sm text-slate-400 italic">Ninguna seleccionada</p>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              rounded="full"
              onClick={() => setIsOcPickerOpen(true)}
            >
              {oc ? "Cambiar" : "Elegir"}
            </Button>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Recepción</p>
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/10 bg-slate-50/60 dark:bg-white/5 px-4 py-3">
            <div className="min-w-0">
              {recepcion ? (
                <p className="text-sm font-semibold text-slate-800 dark:text-white truncate">
                  {recepcion.folio}
                </p>
              ) : (
                <p className="text-sm text-slate-400 italic">
                  {oc ? "Ninguna seleccionada" : "Elige primero la orden de compra"}
                </p>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              rounded="full"
              disabled={!oc}
              onClick={() => setIsRecepcionPickerOpen(true)}
            >
              {recepcion ? "Cambiar" : "Elegir"}
            </Button>
          </div>
        </div>

        {/* Heredada de la OC, como el proveedor y la moneda: se muestra para que
            se vea en qué sucursal queda la factura, sin poder cambiarla. */}
        <FormInput
          label="Sucursal"
          value={oc ? oc.sucursal_nombre || "Sin sucursal" : ""}
          placeholder="Se toma de la orden de compra"
          readOnly
          tabIndex={-1}
          aria-readonly="true"
          className={`${COMPACT_FIELD_CLS} ${READ_ONLY_INPUT_CLS}`}
        />
      </div>

      <div className="flex items-center justify-between gap-3 pt-2">
        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
          {oc && recepcion
            ? `${ocLabel} · ${recepcion.folio}`
            : "Elige la orden de compra y la recepción que cubre la factura."}
        </p>
        <Button
          variant="primary"
          disabled={!canContinueFromDocumentStep(documento)}
          onClick={onContinue}
        >
          Continuar
        </Button>
      </div>

      <PurchaseOrderSelectorDialog
        open={isOcPickerOpen}
        onOpenChange={setIsOcPickerOpen}
        selectedOc={
          oc ? { id: oc.id, folio: ocLabel, proveedorNombre: oc.proveedor_nombre ?? "" } : null
        }
        onConfirm={(next) => onChange(withOc(documento, next))}
      />
      <ReceptionSelectorDialog
        open={isRecepcionPickerOpen}
        onOpenChange={setIsRecepcionPickerOpen}
        ocId={oc?.id ?? 0}
        selectedRecepcionId={recepcion?.id ?? 0}
        onConfirm={(next) => onChange(withRecepcion(documento, next))}
      />
    </div>
  );
}
