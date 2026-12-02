import { useSession } from "next-auth/react";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { hasPermission } from "@/src/utils/permissions";
import { getRfidReconciliationsPage } from "@/src/features/rfid-reconciliations/services/actions";
import { RFID_RECONCILIATIONS_KEY } from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import type { RfidReconciliationRow } from "@/src/features/rfid-reconciliations/interfaces/rfid-reconciliation.interface";
import {
  reconciliationOfferQueryParams,
  type ReconciliationOfferTarget,
} from "../utils/receiptReconciliationLink";

/** Leer encuadres (`GET recepcion-rfid-encuadres/`) pide lo mismo que la ruta de Recepciones. */
const RECONCILIATION_READ_PERMISSION = "R-WMS-RECEPCIONES";

/**
 * Llave de la oferta: cuelga de `["rfid-reconciliations"]`, así que crear o
 * cancelar una recepción, y aceptar o cancelar un encuadre, la releen.
 */
export const receiptReconciliationOfferKey = (target: ReconciliationOfferTarget | null) =>
  [...RFID_RECONCILIATIONS_KEY, "receipt-offer", target] as const;

/**
 * Encuadres RFID que Nueva Recepción puede ligar (EC-985): ACEPTADOS, sin
 * recepción (`?sin_recepcion=true`), de esa OC u OP y ese almacén. Solo con
 * orden y almacén elegidos (`target`) y con permiso de leer encuadres; sin él
 * no se pide nada y la oferta no aparece (no es un error).
 */
export const useReceiptReconciliationOffer = (target: ReconciliationOfferTarget | null) => {
  const { data: session } = useSession();
  const canRead = hasPermission(RECONCILIATION_READ_PERMISSION, session?.user);
  const enabled = target !== null && canRead;
  const { data, isLoading, isInitialError, refetch } = useGuardedQuery(
    {
      queryKey: receiptReconciliationOfferKey(target),
      queryFn: async (): Promise<RfidReconciliationRow[]> =>
        target ? (await getRfidReconciliationsPage(reconciliationOfferQueryParams(target))).results : [],
      enabled,
    },
    {
      toastId: "receipt-reconciliation-offer-refetch-error",
      errorMessage: "No se pudieron actualizar los encuadres RFID. Mostrando datos anteriores.",
    },
  );
  return {
    enabled,
    offers: enabled ? (data ?? []) : [],
    hasLoaded: enabled && data !== undefined,
    isLoading: enabled && isLoading,
    isInitialError: enabled && isInitialError,
    refetch,
  };
};
