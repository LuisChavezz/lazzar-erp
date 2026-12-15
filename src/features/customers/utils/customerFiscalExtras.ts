import type { CustomerFormValues } from "../schemas/customer.schema";

/**
 * Campos opcionales del domicilio fiscal y la CURP (EC-1113): el backend los
 * acepta como texto nullable (`max_length` 20, 20, 120 y 18 en `Cliente`).
 */
export const CUSTOMER_FISCAL_EXTRA_FIELDS = [
  "numero_exterior",
  "numero_interior",
  "delegacion",
  "curp",
] as const;

export type CustomerFiscalExtraField = (typeof CUSTOMER_FISCAL_EXTRA_FIELDS)[number];

export type CustomerFiscalExtrasPayload = Partial<Record<CustomerFiscalExtraField, string | null>>;

/**
 * Lo que el alta o la edición mandan de estos campos: el texto sin espacios
 * sobrantes, o `null` si quedó vacío.
 *
 * `saved` es el cliente con el que se hidrató la edición (sin él, el alta). Si
 * esa lectura no traía un campo y el formulario lo dejó vacío, se OMITE: el PUT
 * conserva lo guardado, en vez de borrar un valor que el formulario nunca vio.
 */
export const customerFiscalExtrasPayload = (
  values: Pick<CustomerFormValues, CustomerFiscalExtraField>,
  saved?: Partial<Record<CustomerFiscalExtraField, string | null | undefined>>,
): CustomerFiscalExtrasPayload => {
  const payload: CustomerFiscalExtrasPayload = {};
  for (const field of CUSTOMER_FISCAL_EXTRA_FIELDS) {
    const value = (values[field] ?? "").trim();
    if (saved && saved[field] === undefined && !value) continue;
    payload[field] = value || null;
  }
  return payload;
};
