import { changedValues } from "@/src/utils/changedValues";
import type { CustomerAddressUpdate } from "../interfaces/customer-address.interface";
import type { CustomerAddressFormValues } from "../schemas/customer-address.schema";

/**
 * Valores del formulario en la forma en que se comparan y se envían: textos sin
 * espacios sobrantes, `referencias` vacía como `""` y `is_default` booleano. No
 * pasa por el esquema: una dirección heredada puede no cumplirlo.
 */
const toAddressWriteFields = (values: CustomerAddressFormValues): Required<CustomerAddressUpdate> => ({
  destinatario: values.destinatario.trim(),
  empresa_envio: values.empresa_envio.trim(),
  telefono_envio: values.telefono_envio.trim(),
  celular_envio: values.celular_envio.trim(),
  direccion_envio: values.direccion_envio.trim(),
  colonia_envio: values.colonia_envio.trim(),
  codigo_postal: values.codigo_postal.trim(),
  ciudad_envio: values.ciudad_envio.trim(),
  estado_envio: values.estado_envio.trim(),
  referencias: (values.referencias ?? "").trim(),
  is_default: Boolean(values.is_default),
});

/**
 * Cuerpo del `PATCH` de una dirección (EC-1168): SOLO lo que difiere de como se
 * abrió el formulario, para no pisar lo que otra persona guardó mientras tanto.
 * Ambos lados se normalizan igual, así que los espacios sobrantes no cuentan
 * como cambio. Sin cambios es `{}`, y entonces no se envía nada. `cliente`
 * nunca va: el backend conserva el que la dirección ya tiene.
 */
export const buildCustomerAddressUpdatePayload = (
  initial: CustomerAddressFormValues,
  values: CustomerAddressFormValues,
): CustomerAddressUpdate => changedValues(toAddressWriteFields(initial), toAddressWriteFields(values));
