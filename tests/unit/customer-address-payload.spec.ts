import { expect, test } from "@playwright/test";
import type { CustomerAddressFormValues } from "@/src/features/customers/schemas/customer-address.schema";
import { buildCustomerAddressUpdatePayload } from "@/src/features/customers/utils/customerAddressWritePayload";

/** EC-1168 (issue #736): el PATCH de una dirección lleva solo lo que cambió. */

const initial: CustomerAddressFormValues = {
  destinatario: "QUIEN RECIBE",
  empresa_envio: "PAQUETERIA",
  telefono_envio: "3312345678",
  celular_envio: "3398765432",
  direccion_envio: "CALLE 1",
  colonia_envio: "CENTRO",
  codigo_postal: "44100",
  ciudad_envio: "GUADALAJARA",
  estado_envio: "JALISCO",
  referencias: "PORTON AZUL",
  is_default: true,
};

const TEXT_FIELDS = (Object.keys(initial) as (keyof CustomerAddressFormValues)[]).filter(
  (field) => field !== "is_default",
);

test("sin cambios es un cuerpo vacío", () => {
  expect(buildCustomerAddressUpdatePayload(initial, { ...initial })).toEqual({});
});

for (const field of TEXT_FIELDS) {
  test(`${field}: viaja solo y recortado; los espacios sobrantes no cuentan en ningún lado`, () => {
    expect(buildCustomerAddressUpdatePayload(initial, { ...initial, [field]: "  OTRO " })).toEqual({ [field]: "OTRO" });
    const padded = { ...initial, [field]: ` ${initial[field]} ` };
    expect(buildCustomerAddressUpdatePayload(initial, padded)).toEqual({});
    expect(buildCustomerAddressUpdatePayload(padded, initial)).toEqual({});
  });
}

test("is_default se compara como booleano y viaja solo si se cambió", () => {
  expect(buildCustomerAddressUpdatePayload(initial, { ...initial, is_default: false })).toEqual({ is_default: false });
  expect(
    buildCustomerAddressUpdatePayload({ ...initial, is_default: undefined }, { ...initial, is_default: false }),
  ).toEqual({});
});

test("referencias: ausente y vacía son lo mismo, y vaciarla sí se envía", () => {
  expect(
    buildCustomerAddressUpdatePayload({ ...initial, referencias: undefined }, { ...initial, referencias: "" }),
  ).toEqual({});
  expect(buildCustomerAddressUpdatePayload(initial, { ...initial, referencias: "  " })).toEqual({ referencias: "" });
});

test("una dirección heredada que no cumple el esquema se compara sin lanzar", () => {
  const legacy = { ...initial, codigo_postal: "1234", celular_envio: "sadfsd" };
  expect(buildCustomerAddressUpdatePayload(legacy, { ...legacy, colonia_envio: "AMERICANA" })).toEqual({
    colonia_envio: "AMERICANA",
  });
});
