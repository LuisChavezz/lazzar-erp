"use client";

import { useEffect, useState } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { useFormFieldErrors } from "@/src/hooks/useFormFieldErrors";
import type { ReceiptOnboardingData } from "@/src/features/receipts/interfaces/receipt-onboarding.interface";
import { candidateSucursalId } from "@/src/features/receipts/utils/receiptCandidates";
import { receiptSeriesOfrecidas } from "@/src/features/receipts/utils/receiptSeries";
import { almacenesDeSucursal } from "@/src/features/purchase-orders/utils/purchaseOrderDelivery";
import {
  purchaseOrderWarehouseRule,
  ruleInitialWarehouseId,
  type ReceiptWarehouseRule,
} from "@/src/features/receipts/utils/receiptWarehouse";
import type { RfidReconciliation } from "../interfaces/rfid-reconciliation.interface";
import {
  buildCreateRfidReconciliationPayload,
  type RfidReconciliationCandidate,
} from "../utils/rfidReconciliationPayload";
import {
  buildRfidReconciliationFormSchema,
  type RfidReconciliationFormField,
  type RfidReconciliationFormValues,
} from "../schemas/rfidReconciliation.schema";
import { useCreateRfidReconciliation } from "./useCreateRfidReconciliation";

export type { RfidReconciliationCandidate };

interface UseRfidReconciliationFormParams {
  candidate: RfidReconciliationCandidate;
  onboardingData: ReceiptOnboardingData | undefined;
  onCreated: (created: RfidReconciliation) => void;
}

/**
 * Paso 2 del alta: almacén, serie y referencias del encuadre. Igual que en
 * Nueva Recepción, solo se ofrecen los almacenes y series de la sucursal de la
 * orden, y el almacén de la OC se preselecciona si está entre ellos. Una OC de
 * producto terminado solo se encuadra en el ALM-00 de su sucursal, como al
 * recibirla (EC-1123/EC-1124): queda fijo ahí, y sin ALM-00 no se puede crear.
 * Se monta de nuevo con cada orden elegida, así que lo preseleccionado se
 * calcula una vez.
 */
export function useRfidReconciliationForm({ candidate, onboardingData, onCreated }: UseRfidReconciliationFormParams) {
  const sucursalId = candidateSucursalId(candidate);
  const warehouses = almacenesDeSucursal(onboardingData?.catalogos.almacenes ?? [], sucursalId);
  const series = receiptSeriesOfrecidas(onboardingData?.catalogos.series_recepcion ?? [], sucursalId);
  const schema = buildRfidReconciliationFormSchema(series);
  // Las OP no cambian aquí: el backend no exige ALM-00 para encuadrarlas.
  const warehouseRule: ReceiptWarehouseRule =
    candidate.type === "compra"
      ? purchaseOrderWarehouseRule(candidate.order, warehouses)
      : { kind: "choose", initialId: 0 };

  const [initialValues] = useState<RfidReconciliationFormValues>(() => ({
    almacen: ruleInitialWarehouseId(warehouseRule),
    // Sin serie propuesta (EC-1124): RT o RZ la elige el usuario.
    serie_codigo: "",
    remision: "",
    factura_referencia: "",
    observaciones: "",
  }));

  const { getError, setServerFieldError, clearFieldErrors, replaceClientErrors, clearServerErrors } =
    useFormFieldErrors<RfidReconciliationFormField>();
  const mutation = useCreateRfidReconciliation({ onFieldError: setServerFieldError, onSuccess: onCreated });

  const form = useForm({
    defaultValues: initialValues,
    onSubmit: ({ value }) => {
      if (mutation.isPending) return;
      clearServerErrors();
      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        const errors: Partial<Record<RfidReconciliationFormField, string>> = {};
        for (const issue of parsed.error.issues) {
          const field = issue.path[0] as RfidReconciliationFormField;
          errors[field] ??= issue.message;
        }
        replaceClientErrors(errors);
        return;
      }
      replaceClientErrors({});
      mutation.mutate(buildCreateRfidReconciliationPayload(candidate, parsed.data));
    },
  });

  // La regla se recalcula con cada catálogo, el valor inicial no: tras un
  // refetch (p. ej. después de un error al crear) la regla puede pasar a
  // `fixed` con el campo en otro valor. Un select deshabilitado nunca debe
  // quedarse con un valor que el usuario no puede cambiar: se lleva al ALM-00.
  const almacen = useStore(form.store, (state) => state.values.almacen);
  const fixedWarehouseId = warehouseRule.kind === "fixed" ? warehouseRule.warehouseId : null;
  useEffect(() => {
    if (fixedWarehouseId === null || almacen === fixedWarehouseId) return;
    form.setFieldValue("almacen", fixedWarehouseId);
  }, [fixedWarehouseId, almacen, form]);

  return { form, warehouses, warehouseRule, series, getError, clearFieldErrors, isPending: mutation.isPending };
}
