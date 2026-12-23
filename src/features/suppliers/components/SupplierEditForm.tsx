"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { ErrorState } from "@/src/components/ErrorState";
import { FormSecondaryButton } from "@/src/components/FormButtons";
import { Loader } from "@/src/components/Loader";
import { CUSTOMER_EDIT_READ, customerEditReadState } from "@/src/features/customers/utils/customerEditRead";
import { markNotified } from "@/src/hooks/useHasLoadedQuery";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import { SUPPLIER_DETAIL_TOAST_ID, useSupplier } from "../hooks/useSupplier";
import type { Supplier } from "../interfaces/supplier.interface";
import SupplierForm from "./SupplierForm";

interface SupplierEditFormProps {
  supplierId: number;
  onSuccess: () => void;
  /** El formulario ya está en pantalla: desde aquí puede haber algo capturado. */
  onReady?: () => void;
}

/**
 * Edición de un proveedor sembrada con su detalle LEÍDO EN ESTA APERTURA
 * (EC-1173), como la de clientes (`CustomerEditForm`, EC-1118), de donde sale la
 * regla de la lectura: nunca con la fila de la tabla, el catálogo ni un detalle
 * en caché cuya relectura falló. El PATCH solo manda lo que difiere de esa base,
 * y con una vieja se perdería una corrección válida ("No hay cambios que
 * guardar").
 *
 * La base se congela al llegar: una relectura posterior no cambia los valores ni
 * la base de un formulario a medio capturar.
 */
export function SupplierEditForm({ supplierId, onSuccess, onReady }: SupplierEditFormProps) {
  const {
    data,
    dataUpdatedAt,
    errorUpdatedAt,
    error,
    isFetching,
    isFetchedAfterMount,
    isPlaceholderData,
    isInitialError,
    isNotFound,
    isValidId,
    refetch,
  } = useSupplier(String(supplierId), CUSTOMER_EDIT_READ);
  const [snapshot, setSnapshot] = useState<Supplier | null>(null);

  const readState = customerEditReadState({
    isValidId,
    hasData: data !== undefined,
    isPlaceholderData,
    isFetchedAfterMount,
    isInitialError,
    isNotFound,
    dataUpdatedAt,
    errorUpdatedAt,
  });

  // Ajuste en render, no en un efecto: la primera lectura buena de esta
  // apertura es la base del formulario y ya no se mueve.
  if (snapshot === null && readState === "ready" && data) {
    setSnapshot(data);
  }

  const isReady = snapshot !== null;
  const notifyReady = useEffectEvent(() => onReady?.());
  useEffect(() => {
    if (isReady) notifyReady();
  }, [isReady]);

  // El fallo se muestra aquí. La página de detalle observa la misma consulta y
  // lo repetiría en un toast: se marca como ya avisado (los efectos de un hijo
  // corren antes que los de su padre).
  const isFailureShown = !isReady && readState === "failed";
  useEffect(() => {
    if (isFailureShown) markNotified(SUPPLIER_DETAIL_TOAST_ID, errorUpdatedAt);
  }, [isFailureShown, errorUpdatedAt]);

  if (snapshot) {
    return <SupplierForm supplierToEdit={snapshot} onSuccess={onSuccess} />;
  }

  if (readState === "not-found" || readState === "failed") {
    const notFound = readState === "not-found";
    // `error` es `null` si falló la RELECTURA de un detalle en caché.
    const canRetry = !notFound && (error === null || isRetryableLoadError(error));
    return (
      <div className="space-y-4 pt-2">
        <ErrorState
          title={notFound ? "Proveedor no disponible" : "No se pudo cargar el proveedor"}
          message={
            notFound
              ? "El proveedor no existe, está desactivado o no tienes acceso a él."
              : error === null
                ? "No se pudieron leer sus datos actuales. Intenta de nuevo."
                : detailLoadErrorMessage(error, {
                    subject: "el proveedor",
                    forbiddenFallback: "No tienes acceso a este proveedor.",
                  })
          }
        />
        {canRetry && (
          <div className="flex justify-end gap-3">
            <FormSecondaryButton
              label={isFetching ? "Reintentando…" : "Reintentar"}
              disabled={isFetching}
              onClick={() => void refetch()}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="w-full pt-2">
      <Loader title="Cargando proveedor" message="Obteniendo los datos vigentes del proveedor..." />
    </div>
  );
}
