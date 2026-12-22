import { useCallback, useRef } from "react";
import type { AnyFormApi } from "@tanstack/react-form";
import type { QuoteFormValues } from "../schemas/quote.schema";
import {
  selectCustomerShipping,
  toggleFiscalShipping,
  type ShippingCopy,
} from "../utils/fiscalShipping";

/** Lo que se necesita de un formulario de TanStack Form con `QuoteFormValues`. */
type FiscalShippingForm = Pick<AnyFormApi, "state" | "setFieldValue">;

/**
 * "Enviar al domicilio fiscal" (EC-1164): guarda la copia de los datos de envío
 * y escribe en el formulario lo que deciden las reglas de `utils/fiscalShipping`.
 *
 * Todo pasa en el evento, no en un efecto que observe la casilla: la copia tiene
 * que leerse ANTES de sobrescribir el envío. No hace falta observar los campos
 * fiscales: son de solo lectura y solo cambian al elegir cliente
 * (`selectCustomer`) o al restablecer el formulario, que desmarca la casilla.
 */
export function useFiscalShipping(form: FiscalShippingForm) {
  const copyRef = useRef<ShippingCopy | null>(null);

  const applyChange = useCallback(
    ({ checked, shipping, copy }: ReturnType<typeof toggleFiscalShipping>) => {
      copyRef.current = copy;
      form.setFieldValue("enviarDomicilioFiscal", checked);
      for (const [field, value] of Object.entries(shipping)) {
        form.setFieldValue(field, value);
      }
    },
    [form],
  );

  const toggle = useCallback(
    (checked: boolean) => {
      const values: QuoteFormValues = form.state.values;
      applyChange(toggleFiscalShipping(checked, values, copyRef.current));
    },
    [applyChange, form],
  );

  const selectCustomer = useCallback(
    (
      selection: Parameters<typeof selectCustomerShipping>[0],
      customer: Parameters<typeof selectCustomerShipping>[2],
    ) => {
      const values: QuoteFormValues = form.state.values;
      applyChange(selectCustomerShipping(selection, values, customer, copyRef.current));
    },
    [applyChange, form],
  );

  /** Al restablecer el formulario: la copia era de lo que se descartó. */
  const discardCopy = useCallback(() => {
    copyRef.current = null;
  }, []);

  return { toggle, selectCustomer, discardCopy };
}
