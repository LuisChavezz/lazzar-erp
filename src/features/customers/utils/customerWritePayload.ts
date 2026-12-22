import { normalizeCapturedDecimal } from "@/src/utils/decimal";
import type { CustomerFormValues } from "../schemas/customer.schema";
import type { Customer, CustomerCreate, CustomerUpdate } from "../interfaces/customer.interface";

/**
 * Cómo viajan los valores del formulario de clientes al backend, en el alta
 * (`POST`) y en la edición (`PATCH`, EC-1118). Puro: lo usa `useCustomerForm`.
 */

/** RFC como lo captura y lo guarda el backend: sin espacios y en mayúsculas. */
export const normalizeRfc = (value: string) => value.trim().toUpperCase();

/** Campos opcionales del domicilio fiscal y la CURP (EC-1113): vacío viaja como `null`. */
const FISCAL_EXTRA_FIELDS = ["numero_exterior", "numero_interior", "delegacion", "curp"] as const;

/** Todo lo que el formulario escribe, sin `empresa`. */
type CustomerWriteFields = Required<Omit<CustomerCreate, "empresa">>;

/**
 * Valores del formulario en la forma en que los recibe el backend. Los textos
 * obligatorios van sin espacios sobrantes (EC-1166). Teléfono y correo vacíos
 * son `""`; los extras fiscales, sin espacios sobrantes o `null`; crédito vacío
 * es 0.
 */
export const toCustomerWriteFields = (values: CustomerFormValues): CustomerWriteFields => {
  const fields: CustomerWriteFields = {
    razon_social: values.razon_social.trim(),
    nombre: values.nombre.trim(),
    telefono: values.telefono ?? "",
    correo: values.correo ?? "",
    rfc: values.rfc.trim(),
    direccion_fiscal: values.direccion_fiscal.trim(),
    colonia: values.colonia.trim(),
    codigo_postal: values.codigo_postal.trim(),
    ciudad: values.ciudad.trim(),
    estado: values.estado.trim(),
    numero_exterior: null,
    numero_interior: null,
    delegacion: null,
    curp: null,
    sat_regimen_fiscal: values.sat_regimen_fiscal,
    sat_uso_cfdi: values.sat_uso_cfdi,
    dias_credito: Number(values.dias_credito || 0),
    limite_credito: normalizeCapturedDecimal(values.limite_credito) || "0",
  };
  for (const field of FISCAL_EXTRA_FIELDS) {
    fields[field] = (values[field] ?? "").trim() || null;
  }
  return fields;
};

const CREDIT_FIELDS = ["dias_credito", "limite_credito"] as const;

type WriteField = keyof CustomerWriteFields;

/** ¿Mismo valor para el backend? El RFC se compara normalizado y el límite como número. */
const isSameValue = (field: WriteField, a: CustomerWriteFields, b: CustomerWriteFields) => {
  if (field === "rfc") return normalizeRfc(a.rfc) === normalizeRfc(b.rfc);
  if (field === "limite_credito") return Number(a.limite_credito) === Number(b.limite_credito);
  return a[field] === b[field];
};

/**
 * Cuerpo del `PATCH` de la edición: SOLO los campos cuyo valor difiere del que
 * tenía el formulario al abrirse (`initial`, sembrado con el detalle fresco).
 * Así un valor que otra persona guardó mientras tanto no se pisa con uno viejo,
 * y lo que llenó la constancia cuenta como cualquier otro cambio.
 *
 * - Los espacios sobrantes no cuentan como cambio, ni en lo capturado ni en lo
 *   guardado: ambos lados pasan por `toCustomerWriteFields`.
 * - Sin cambios es `{}`: el `PATCH` vacío se manda igual, porque volver a
 *   guardar es como un cliente heredado se sube a Facturama.
 * - Con `rfc` va también `codigo_postal`: el backend solo valida el CP que
 *   recibe, y debe revalidarlo contra el RFC nuevo.
 * - Sin `includeCredit` (quien no tiene el permiso de crédito) nunca van
 *   `dias_credito` ni `limite_credito`.
 * - `empresa` nunca va: el backend la ignora (es de solo lectura).
 */
export const buildCustomerUpdatePayload = (
  values: CustomerFormValues,
  initial: CustomerFormValues,
  { includeCredit }: { includeCredit: boolean },
): CustomerUpdate => {
  const next = toCustomerWriteFields(values);
  const before = toCustomerWriteFields(initial);
  const payload: CustomerUpdate = {};
  for (const field of Object.keys(next) as WriteField[]) {
    if (!includeCredit && (CREDIT_FIELDS as readonly string[]).includes(field)) continue;
    if (isSameValue(field, next, before)) continue;
    (payload as Record<WriteField, unknown>)[field] = next[field];
  }
  if ("rfc" in payload) {
    payload.codigo_postal = next.codigo_postal;
  }
  return payload;
};

/** Ids de los catálogos SAT que el formulario puede seleccionar. */
export interface CustomerSatCatalogIds {
  regimenes: ReadonlySet<number>;
  usosCfdi: ReadonlySet<number>;
}

/**
 * Valores con que se abre la edición. Un régimen o uso de CFDI que el catálogo
 * no tiene queda en 0 (sin selección): el esquema obliga a elegir uno.
 */
export const customerToFormValues = (
  customer: Customer,
  { regimenes, usosCfdi }: CustomerSatCatalogIds,
): CustomerFormValues => ({
  razon_social: customer.razon_social,
  nombre: customer.nombre,
  telefono: customer.telefono,
  correo: customer.correo,
  rfc: customer.rfc,
  direccion_fiscal: customer.direccion_fiscal,
  colonia: customer.colonia,
  codigo_postal: customer.codigo_postal,
  ciudad: customer.ciudad,
  estado: customer.estado,
  numero_exterior: customer.numero_exterior ?? "",
  numero_interior: customer.numero_interior ?? "",
  delegacion: customer.delegacion ?? "",
  curp: customer.curp ?? "",
  sat_regimen_fiscal: regimenes.has(customer.sat_regimen_fiscal) ? customer.sat_regimen_fiscal : 0,
  sat_uso_cfdi: usosCfdi.has(customer.sat_uso_cfdi) ? customer.sat_uso_cfdi : 0,
  dias_credito: String(customer.dias_credito),
  limite_credito: customer.limite_credito,
});
