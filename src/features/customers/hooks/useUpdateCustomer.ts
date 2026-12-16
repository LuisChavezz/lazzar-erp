import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateCustomer } from "../services/actions";
import { customerKpisQueryKey } from "./useCustomerKpis";
import { CustomerUpdate } from "../interfaces/customer.interface";
import toast from "react-hot-toast";
import { toastCustomerSaved } from "./customerSaveToast";
import {
  CustomerFormField,
  getCustomerFormFields,
  getCustomerWriteErrorMessage,
  SetCustomerFieldError,
} from "./customerErrorMessages";

interface UpdateCustomerPayload {
  id: number;
  changes: CustomerUpdate;
}

interface UseUpdateCustomerOptions {
  setError?: SetCustomerFieldError;
  /** Rechazo que no es de un campo (p.ej. Facturama), para el banner del formulario. */
  onFormError?: (message: string) => void;
  /** Campos que pinta el formulario; un error de cualquier otro va a `onFormError`. */
  formFields?: readonly CustomerFormField[];
}

export const useUpdateCustomer = ({
  setError,
  onFormError,
  formFields = getCustomerFormFields(false),
}: UseUpdateCustomerOptions = {}) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, changes }: UpdateCustomerPayload) => updateCustomer(id, changes),
    onSuccess: (customer, { id }) => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      // `useCustomer` usa el id de la URL (string) en su queryKey.
      queryClient.invalidateQueries({ queryKey: ["customer", String(id)] });
      // Los drill-downs de los indicadores muestran `cliente.nombre`; editarlo
      // dejaría el nombre viejo en el top de ventas y en la cartera.
      queryClient.invalidateQueries({ queryKey: customerKpisQueryKey });
      // Completar el cliente lo sube a Facturama en este mismo guardado.
      toastCustomerSaved(customer, "Cliente actualizado correctamente");
    },
    onError: (error) => {
      const formError = getCustomerWriteErrorMessage(error, formFields, setError);
      if (formError) {
        onFormError?.(formError);
      }
      toast.error(formError ?? "No se pudo actualizar el cliente");
    },
  });
};
