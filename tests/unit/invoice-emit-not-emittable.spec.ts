import { expect, test } from "@playwright/test";
import {
  describeNotEmittableInvoice,
  isInvoiceEmittable,
} from "@/src/features/invoicing/utils/invoiceEmission";

/**
 * Pruebas unitarias de EC-1106: qué dice "Emitir factura" cuando la relectura
 * previa encuentra la factura fuera de `Borrador` activo. El caso que motivó el
 * cambio es el reintento tras un corte: la factura ya está `Emitida` y el
 * aviso NO debe decir "no se emitió". Corren con `npm run test:unit`.
 */

const base = { id: 41, folio: "F-00119" as string | null };

test("Emitida: aviso de que ya está emitida, sin decir que no se emitió", () => {
  const invoice = { ...base, activo: true, estatus: "Emitida" };
  expect(isInvoiceEmittable(invoice)).toBe(false);
  const result = describeNotEmittableInvoice(invoice);
  expect(result.kind).toBe("emitted");
  expect(result.message).toBe("La factura F-00119 ya está emitida; no hace falta emitirla de nuevo.");
  expect(result.message).not.toMatch(/no se emiti/);
});

test("Cancelada: ya no puede emitirse", () => {
  expect(describeNotEmittableInvoice({ ...base, activo: true, estatus: "Cancelada" })).toEqual({
    kind: "cancelled",
    message: "La factura F-00119 está cancelada; ya no puede emitirse.",
  });
});

test("eliminada: no se emitió, con cualquier estatus", () => {
  for (const estatus of ["Borrador", "Emitida", "Cancelada"]) {
    expect(describeNotEmittableInvoice({ ...base, activo: false, estatus })).toEqual({
      kind: "deleted",
      message: "La factura F-00119 fue eliminada; no se emitió.",
    });
  }
});

test("sin folio usa #id", () => {
  expect(describeNotEmittableInvoice({ id: 7, folio: null, activo: true, estatus: "Emitida" }).message).toBe(
    "La factura #7 ya está emitida; no hace falta emitirla de nuevo.",
  );
});

test("activo desconocido o estatus no reconocido: no afirma si se emitió", () => {
  for (const invoice of [
    { ...base, estatus: "Borrador" },
    { ...base, activo: true, estatus: "Pagada" },
  ]) {
    const result = describeNotEmittableInvoice(invoice);
    expect(result.kind).toBe("other");
    expect(result.message).not.toMatch(/no se emiti|ya está emitida/);
  }
});
