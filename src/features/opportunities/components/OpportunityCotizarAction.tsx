"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { PedidosIcon } from "@/src/components/Icons";
import { Button } from "@/src/components/Button";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { useCreateAndOpenQuote } from "@/src/features/quotes/hooks/useCreateAndOpenQuote";
import { getQuoteOnboardingContextQueryOptions } from "@/src/features/quotes/hooks/useQuoteOnboardingData";
import {
  cotizarOpportunityMutationKey,
  useCotizarOpportunity,
} from "../hooks/useCotizarOpportunity";
import {
  getOpportunityClienteLabel,
  isOpportunityClienteHidden,
} from "../utils/opportunityClienteLabel";
import type { Opportunity } from "../interfaces/opportunity.interface";

interface OpportunityCotizarActionProps {
  opportunity: Opportunity;
  /** Cotizaciones que la oportunidad YA tiene: con alguna, la confirmación avisa. */
  cotizacionesCount: number;
}

const CUSTOMER_CHECK_TOAST_ID = "cotizar-customer-check";

/**
 * Botón "Cotizar" con su confirmación. Quien lo monta decide si se muestra
 * (cliente, estado y permisos); el flujo —POST no idempotente con candado y
 * navegación a la cotización nueva en una transición— es el de
 * `useCreateAndOpenQuote`, el mismo de "Recompra".
 *
 * **Antes de confirmar se comprueba que el cliente se pueda cotizar.** La
 * edición de la cotización arma los datos de facturación con el catálogo de
 * clientes del onboarding de cotizaciones (`busqueda.clientes`: los que este
 * usuario puede cotizar); con un cliente que no está ahí abriría en blanco. Se
 * consulta AL HACER CLIC y no al pintar el botón: así el botón no desaparece
 * sin explicación —si el cliente no está, se dice por qué; si la consulta
 * falla, se ofrece reintentar— y el detalle no lo carga solo por mostrarse.
 * Pide solo el CONTEXTO del onboarding (`producto_limit=1`, EC-1045), sin el
 * catálogo de productos, con la MISMA consulta que la edición
 * (`getQuoteOnboardingContextQueryOptions`), que la encuentra ya en caché al
 * llegar.
 */
export function OpportunityCotizarAction({
  opportunity,
  cotizacionesCount,
}: OpportunityCotizarActionProps) {
  const queryClient = useQueryClient();
  const { mutateAsync: cotizar } = useCotizarOpportunity(opportunity.id);
  const {
    isCreating: isCotizando,
    openConfirm,
    triggerProps,
    confirmDialogProps,
  } = useCreateAndOpenQuote({
    mutationKey: cotizarOpportunityMutationKey(opportunity.id),
    create: async () =>
      (await cotizar({ id: opportunity.id, cliente: opportunity.cliente })).cotizacion_id,
  });

  const [isCheckingCustomer, setIsCheckingCustomer] = useState(false);
  // Los textos de la confirmación se fijan AL ABRIRLA. Con la cuenta en vivo,
  // tras crear la primera cotización el detalle se relee y el diálogo —aún
  // cerrándose— pasaba a preguntar "ya tiene 1; ¿crear otra?".
  const [countAtOpen, setCountAtOpen] = useState(cotizacionesCount);

  const checkCustomerAndOpen = async () => {
    setIsCheckingCustomer(true);
    try {
      const onboarding = await queryClient.fetchQuery(getQuoteOnboardingContextQueryOptions());
      const isQuotable = onboarding.busqueda.clientes.some(
        (customer) => String(customer.id) === String(opportunity.cliente)
      );
      if (!isQuotable) {
        // Un cliente oculto llega justo aquí (no está entre los cotizables): no
        // se nombra ni se le pide revisar algo que no ve (EC-940).
        toast.error(
          isOpportunityClienteHidden(opportunity)
            ? "No puedes cotizar: el cliente de esta oportunidad no es visible para ti."
            : `No puedes cotizar a ${
                getOpportunityClienteLabel(opportunity) ?? "este cliente"
              }: no está entre tus clientes activos para cotizar. Revisa que esté activo y asignado a ti.`,
          { id: CUSTOMER_CHECK_TOAST_ID, duration: 8000 }
        );
        return;
      }
      toast.dismiss(CUSTOMER_CHECK_TOAST_ID);
      setCountAtOpen(cotizacionesCount);
      openConfirm();
    } catch (error) {
      console.error(error);
      toast.error(
        (currentToast) => (
          <span className="flex items-center gap-3">
            No se pudo comprobar el cliente de la oportunidad.
            <button
              type="button"
              onClick={() => {
                toast.dismiss(currentToast.id);
                void checkCustomerAndOpen();
              }}
              className="font-semibold underline cursor-pointer whitespace-nowrap"
            >
              Reintentar
            </button>
          </span>
        ),
        { id: CUSTOMER_CHECK_TOAST_ID, duration: 10000 }
      );
    } finally {
      setIsCheckingCustomer(false);
    }
  };

  const hasCotizaciones = countAtOpen > 0;
  const clienteLabel = getOpportunityClienteLabel(opportunity);
  const paraQuien = clienteLabel ? ` para ${clienteLabel}` : "";
  const queSeCrea = `Se creará una cotización NUEVA en borrador${paraQuien}, ligada a esta oportunidad; podrás capturar sus productos antes de enviarla a revisión.`;
  const yaTiene = `Esta oportunidad ya tiene ${countAtOpen} ${
    countAtOpen === 1 ? "cotización" : "cotizaciones"
  }; ¿crear otra?`;
  const idleConfirmText = hasCotizaciones ? "Crear otra" : "Crear cotización";

  return (
    <>
      <Button
        variant="primary"
        onClick={checkCustomerAndOpen}
        disabled={triggerProps.disabled || isCheckingCustomer}
        leftIcon={<PedidosIcon className="w-4 h-4" aria-hidden="true" />}
      >
        {isCheckingCustomer ? "Comprobando..." : "Cotizar"}
      </Button>
      <ConfirmDialog
        {...confirmDialogProps}
        title={hasCotizaciones ? "Crear otra cotización" : "Crear cotización"}
        description={hasCotizaciones ? `${yaTiene} ${queSeCrea}` : queSeCrea}
        confirmText={isCotizando ? "Creando..." : idleConfirmText}
        confirmColor="blue"
      />
    </>
  );
}
