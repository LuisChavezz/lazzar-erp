import { expect, test } from "@playwright/test";
import {
  canStampCobroRep,
  isCobroRepStampable,
} from "@/src/features/collections/utils/cobroRepStamping";
import type { Cobro } from "@/src/features/collections/interfaces/collection.interface";
import { cobroRow } from "./support/cobroFixture";

/**
 * EC-1108: "Timbrar REP" solo se ofrece a un cobro de facturas PPD
 * (`facturas_ppd === true`); sin el campo (una respuesta de escritura) tampoco.
 * Las demás condiciones del cobro no cambian.
 */

const writer = { role: "user", permissions: ["E-FIN-FACTURAS"] };
const reader = { role: "user", permissions: ["R-CONTABILIDAD-CXC"] };

test("de facturas PPD, aplicado, activo y sin REP: se ofrece", () => {
  const cobro = cobroRow({ facturas_ppd: true });
  expect(isCobroRepStampable(cobro)).toBe(true);
  expect(canStampCobroRep(cobro, writer)).toBe(true);
  expect(canStampCobroRep(cobro, reader)).toBe(false);
});

test("con alguna factura que no es PPD, no se ofrece", () => {
  const cobro = cobroRow({ facturas_ppd: false });
  expect(isCobroRepStampable(cobro)).toBe(false);
  expect(canStampCobroRep(cobro, writer)).toBe(false);
});

test("sin `facturas_ppd`, no se ofrece", () => {
  const cobro: Partial<Cobro> & Cobro = cobroRow();
  delete cobro.facturas_ppd;
  expect(isCobroRepStampable(cobro)).toBe(false);
  expect(canStampCobroRep(cobro, writer)).toBe(false);
});

test("de facturas PPD, las demás condiciones siguen valiendo", () => {
  const blocked: Partial<Cobro>[] = [
    { estatus: "Borrador" },
    { estatus: "Cancelado" },
    { activo: false },
    { rep_uuid: "UUID" },
    { rep_pendiente: true },
  ];
  for (const values of blocked) {
    expect(isCobroRepStampable(cobroRow({ facturas_ppd: true, ...values })), JSON.stringify(values)).toBe(
      false,
    );
  }
});
