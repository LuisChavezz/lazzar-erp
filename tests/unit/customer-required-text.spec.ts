import { expect, test } from "@playwright/test";
import {
  CustomerFormFields,
  CustomerFormSchema,
  type CustomerFormValues,
} from "@/src/features/customers/schemas/customer.schema";
import {
  CustomerAddressFormSchema,
  type CustomerAddressFormValues,
} from "@/src/features/customers/schemas/customer-address.schema";
import { CODIGO_POSTAL_MESSAGE, RFC_GENERICO_EXTRANJERO } from "@/src/utils/codigoPostal";
import { TELEFONO_MESSAGE } from "@/src/utils/telefonoSchema";

/**
 * EC-1166 (issue #731): un texto obligatorio con solo espacios es "Requerido" y
 * uno con espacios sobrantes sale recortado, en clientes y sus direcciones.
 */

const CUSTOMER: CustomerFormValues = {
  razon_social: "EMPRESA DE PRUEBA",
  nombre: "CONTACTO",
  telefono: "",
  correo: "",
  rfc: "EKU9003173C9",
  direccion_fiscal: "AV. SIEMPRE VIVA",
  colonia: "CENTRO",
  codigo_postal: "44100",
  ciudad: "GUADALAJARA",
  estado: "JALISCO",
  numero_exterior: "",
  numero_interior: "",
  delegacion: "",
  curp: "",
  sat_regimen_fiscal: 1,
  sat_uso_cfdi: 3,
  dias_credito: "",
  limite_credito: "",
};

const ADDRESS: CustomerAddressFormValues = {
  destinatario: "QUIEN RECIBE",
  empresa_envio: "PAQUETERIA",
  telefono_envio: "33 1234 5678",
  celular_envio: "3398765432",
  direccion_envio: "CALLE 1",
  colonia_envio: "CENTRO",
  codigo_postal: "44100",
  ciudad_envio: "GUADALAJARA",
  estado_envio: "JALISCO",
};

const CUSTOMER_REQUIRED = [
  "razon_social",
  "nombre",
  "rfc",
  "direccion_fiscal",
  "colonia",
  "codigo_postal",
  "ciudad",
  "estado",
] as const;

const ADDRESS_REQUIRED = [
  "destinatario",
  "empresa_envio",
  "telefono_envio",
  "celular_envio",
  "direccion_envio",
  "colonia_envio",
  "codigo_postal",
  "ciudad_envio",
  "estado_envio",
] as const;

interface ParseOutcome {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}

/** `campo: mensaje` de cada error, en orden. */
const issuesOf = (result: ParseOutcome) =>
  (result.error?.issues ?? []).map((issue) => `${issue.path.join(".")}: ${issue.message}`);

test.describe("CustomerFormSchema", () => {
  for (const field of CUSTOMER_REQUIRED) {
    test(`${field}: solo espacios es Requerido y los sobrantes se recortan`, () => {
      expect(issuesOf(CustomerFormSchema.safeParse({ ...CUSTOMER, [field]: "   " }))).toEqual([`${field}: Requerido`]);
      // El esquema suelto es el que valida al salir del campo.
      expect(CustomerFormFields[field].safeParse(" ").success).toBe(false);
      expect(CustomerFormSchema.parse({ ...CUSTOMER, [field]: `  ${CUSTOMER[field]} ` })[field]).toBe(CUSTOMER[field]);
    });
  }

  test("CP nacional: recortado cumple los 5 dígitos; incompleto sigue fallando", () => {
    expect(issuesOf(CustomerFormSchema.safeParse({ ...CUSTOMER, codigo_postal: " 4410 " }))).toEqual([
      `codigo_postal: ${CODIGO_POSTAL_MESSAGE}`,
    ]);
  });

  test("CP con el RFC genérico de extranjero: texto libre, pero no solo espacios", () => {
    const foreign = { ...CUSTOMER, rfc: RFC_GENERICO_EXTRANJERO };
    expect(issuesOf(CustomerFormSchema.safeParse({ ...foreign, codigo_postal: " " }))).toEqual([
      "codigo_postal: Requerido",
    ]);
    expect(CustomerFormSchema.parse({ ...foreign, codigo_postal: " SW1A 1AA " }).codigo_postal).toBe("SW1A 1AA");
  });
});

test.describe("CustomerAddressFormSchema", () => {
  for (const field of ADDRESS_REQUIRED) {
    test(`${field}: solo espacios es Requerido y los sobrantes se recortan`, () => {
      expect(issuesOf(CustomerAddressFormSchema.safeParse({ ...ADDRESS, [field]: "   " }))).toEqual([
        `${field}: Requerido`,
      ]);
      expect(CustomerAddressFormSchema.parse({ ...ADDRESS, [field]: `  ${ADDRESS[field]} ` })[field]).toBe(
        ADDRESS[field],
      );
    });
  }

  test("un teléfono con letras conserva el error de formato", () => {
    expect(issuesOf(CustomerAddressFormSchema.safeParse({ ...ADDRESS, telefono_envio: " 33 ABC " }))).toEqual([
      `telefono_envio: ${TELEFONO_MESSAGE}`,
    ]);
  });
});
