"use client";

import { useState } from "react";
import { ErrorState } from "@/src/components/ErrorState";
import { FormCancelButton, FormSecondaryButton } from "@/src/components/FormButtons";
import { Loader } from "@/src/components/Loader";
import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";
import type { CustomerDetail } from "../interfaces/customer.interface";
import { useCustomer } from "../hooks/useCustomer";
import { customerEditReadState } from "../utils/customerEditRead";
import CustomerForm from "./CustomerForm";

interface CustomerEditFormProps {
  customerId: string;
  showCreditFields: boolean;
  onSuccess: () => void;
  onCancel: () => void;
}

/**
 * Edición de un cliente sembrada con su detalle LEÍDO EN ESTA APERTURA
 * (EC-1118): `GET /terceros/clientes/{id}/` con `refetchOnMount: "always"`,
 * aunque haya fila del listado o detalle en caché. El PATCH solo manda lo que
 * difiere de esa base, así que una base vieja reenviaría valores viejos.
 *
 * La base se congela al llegar: una relectura posterior (otra pestaña que
 * invalida `["customer", id]`) no cambia los valores ni la base de un
 * formulario a medio capturar.
 */
export function CustomerEditForm({ customerId, showCreditFields, onSuccess, onCancel }: CustomerEditFormProps) {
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
    refetch,
  } = useCustomer(customerId, { refetchOnMount: "always" });
  const [snapshot, setSnapshot] = useState<CustomerDetail | null>(null);

  const readState = customerEditReadState({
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

  if (snapshot) {
    return <CustomerForm customerToEdit={snapshot} showCreditFields={showCreditFields} onSuccess={onSuccess} />;
  }

  if (readState === "not-found" || readState === "failed") {
    const notFound = readState === "not-found";
    const canRetry = !notFound && (error === null || isRetryableLoadError(error));
    return (
      <div className="space-y-4 pt-2">
        <ErrorState
          title={notFound ? "Cliente no disponible" : "No se pudo cargar el cliente"}
          message={
            notFound
              ? "El cliente no existe, se dio de baja o no tienes acceso a él."
              : detailLoadErrorMessage(error, {
                  subject: "el cliente",
                  id: Number(customerId),
                  forbiddenFallback: "No tienes acceso a este cliente.",
                })
          }
        />
        <div className="flex justify-end gap-3">
          {canRetry && (
            <FormSecondaryButton
              label={isFetching ? "Reintentando…" : "Reintentar"}
              disabled={isFetching}
              onClick={() => void refetch()}
            />
          )}
          <FormCancelButton label="Cerrar" onClick={onCancel} />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full pt-2">
      <Loader title="Cargando cliente" message="Obteniendo los datos vigentes del cliente..." />
    </div>
  );
}
