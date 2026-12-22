import { expect, test } from "@playwright/test";
import {
  getCustomerSelection,
  getFiscalAddressBlockReason,
  isFiscalAddressUsable,
  selectCustomerShipping,
  toggleFiscalShipping,
  type ShippingCopy,
} from "@/src/features/quotes/utils/fiscalShipping";

/**
 * EC-1164: reglas puras de "Enviar al domicilio fiscal". El comportamiento en
 * los formularios se prueba en `fiscal-shipping-forms.spec.ts`.
 */

const FISCAL = {
  clienteNombre: "CONTACTO",
  razonSocial: "CLIENTE SA",
  direccionFiscal: "FISCAL 1",
  coloniaFiscal: "CENTRO",
  codigoPostalFiscal: "44100",
  ciudadFiscal: "GDL",
  estadoFiscal: "JAL",
};
const FISCAL_AS_SHIPPING: ShippingCopy = {
  destinatario: "CONTACTO",
  empresaEnvio: "CLIENTE SA",
  direccionEnvio: "FISCAL 1",
  coloniaEnvio: "CENTRO",
  codigoPostalEnvio: "44100",
  ciudadEnvio: "GDL",
  estadoEnvio: "JAL",
};
const SHIPPING: ShippingCopy = {
  destinatario: "ALMACEN",
  empresaEnvio: "BODEGA SA",
  direccionEnvio: "ENVIO 99",
  coloniaEnvio: "ECOL",
  codigoPostalEnvio: "45000",
  ciudadEnvio: "ZAP",
  estadoEnvio: "JAL",
};
const INCOMPLETE = { ...FISCAL, coloniaFiscal: "  " };

const ADDRESS_FIELDS = [
  "direccionFiscal",
  "coloniaFiscal",
  "codigoPostalFiscal",
  "ciudadFiscal",
  "estadoFiscal",
] as const;

test("el domicilio fiscal solo sirve con sus cinco datos", () => {
  expect(isFiscalAddressUsable(FISCAL)).toBe(true);
  for (const field of ADDRESS_FIELDS) {
    for (const blank of ["", "   ", undefined]) {
      expect(isFiscalAddressUsable({ ...FISCAL, [field]: blank }), `${field}=${blank}`).toBe(false);
    }
  }
});

test("el motivo distingue sin cliente de domicilio incompleto o desconocido", () => {
  expect(getFiscalAddressBlockReason(true, FISCAL)).toBeNull();
  expect(getFiscalAddressBlockReason(false, FISCAL)).toContain("Selecciona un cliente");
  expect(getFiscalAddressBlockReason(true, INCOMPLETE)).toContain(
    "incompleto o no está disponible",
  );
});

test("relación entre el cliente elegido y el anterior", () => {
  expect(getCustomerSelection(0, 5)).toBe("first");
  expect(getCustomerSelection(5, 5)).toBe("same");
  expect(getCustomerSelection(5, 6)).toBe("other");
});

test.describe("Marcar y desmarcar", () => {
  test("marcar copia el fiscal y guarda lo que había; desmarcar lo devuelve", () => {
    const on = toggleFiscalShipping(true, { ...FISCAL, ...SHIPPING }, null);
    expect(on).toEqual({ checked: true, shipping: FISCAL_AS_SHIPPING, copy: SHIPPING });
    expect(toggleFiscalShipping(false, { ...FISCAL, ...FISCAL_AS_SHIPPING }, on.copy)).toEqual({
      checked: false,
      shipping: SHIPPING,
      copy: null,
    });
  });

  test("sin copia, desmarcar deja el envío como está", () => {
    expect(toggleFiscalShipping(false, { ...FISCAL, ...SHIPPING }, null).shipping).toEqual({});
  });

  test("con un domicilio incompleto no se marca ni se escribe nada", () => {
    expect(toggleFiscalShipping(true, { ...INCOMPLETE, ...SHIPPING }, null)).toEqual({
      checked: false,
      shipping: {},
      copy: null,
    });
  });
});

test.describe("Elegir cliente", () => {
  const unchecked = { ...SHIPPING, enviarDomicilioFiscal: false };
  const checked = { ...FISCAL_AS_SHIPPING, enviarDomicilioFiscal: true };

  test("domicilio completo: se marca y se copia; otro cliente descarta la copia", () => {
    for (const selection of ["first", "other"] as const) {
      expect(selectCustomerShipping(selection, unchecked, FISCAL, SHIPPING)).toEqual({
        checked: true,
        shipping: FISCAL_AS_SHIPPING,
        copy: null,
      });
    }
  });

  test("el mismo cliente guarda lo que había, y conserva la copia si ya estaba marcada", () => {
    expect(selectCustomerShipping("same", unchecked, FISCAL, null).copy).toEqual(SHIPPING);
    expect(selectCustomerShipping("same", checked, FISCAL, SHIPPING).copy).toEqual(SHIPPING);
    expect(selectCustomerShipping("same", checked, FISCAL, null).copy).toBeNull();
  });

  test("domicilio incompleto: sin marcar, con los nombres y sin la dirección del anterior", () => {
    const names = { destinatario: "CONTACTO", empresaEnvio: "CLIENTE SA" };
    expect(selectCustomerShipping("first", unchecked, INCOMPLETE, null)).toEqual({
      checked: false,
      shipping: names,
      copy: null,
    });
    expect(selectCustomerShipping("other", checked, INCOMPLETE, SHIPPING)).toEqual({
      checked: false,
      shipping: {
        ...names,
        direccionEnvio: "",
        coloniaEnvio: "",
        codigoPostalEnvio: "",
        ciudadEnvio: "",
        estadoEnvio: "",
      },
      copy: null,
    });
  });

  test("el mismo cliente, ahora con domicilio incompleto: devuelve la copia y no pisa nombres", () => {
    expect(selectCustomerShipping("same", checked, INCOMPLETE, SHIPPING)).toEqual({
      checked: false,
      shipping: SHIPPING,
      copy: null,
    });
    expect(
      selectCustomerShipping("same", { ...unchecked, destinatario: " " }, INCOMPLETE, null).shipping,
    ).toEqual({ ...SHIPPING, destinatario: "CONTACTO" });
  });
});
