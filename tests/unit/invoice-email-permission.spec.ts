import { expect, test } from "@playwright/test";
import { canSendInvoiceEmail } from "@/src/features/invoicing/utils/invoiceEmailPermission";
import { getInvoiceCfdiEmailAvailability } from "@/src/features/invoicing/utils/invoiceCfdiEmail";

/**
 * Pruebas unitarias de EC-1106: "Enviar correo" (con o sin "(no fiscal)") exige
 * ver Facturación Y `E-FIN-FACTURAS`, como "Enviar CFDI". La misma regla
 * (`canSendInvoiceEmail`) decide la acción del detalle, la del menú del
 * listado y el `403` del Route Handler `api/invoices/[invoiceId]/send-email`.
 * Corren con `npm run test:unit`.
 */

const user = (permissions: string[], role = "user") => ({ role, permissions });

test("solo lectura (sección o módulo): no puede enviar", () => {
  expect(canSendInvoiceEmail(user(["R-CONTABILIDAD-FACTURACION"]))).toBe(false);
  expect(canSendInvoiceEmail(user(["R-CONTABILIDAD"]))).toBe(false);
});

test("lectura y E-FIN-FACTURAS: puede enviar", () => {
  expect(canSendInvoiceEmail(user(["R-CONTABILIDAD-FACTURACION", "E-FIN-FACTURAS"]))).toBe(true);
  expect(canSendInvoiceEmail(user(["R-CONTABILIDAD", "E-FIN-FACTURAS"]))).toBe(true);
});

test("E-FIN-FACTURAS sin lectura de Facturación: no puede enviar", () => {
  expect(canSendInvoiceEmail(user(["E-FIN-FACTURAS"]))).toBe(false);
  expect(canSendInvoiceEmail(user(["R-CONTABILIDAD-CXC", "E-FIN-FACTURAS"]))).toBe(false);
});

test("rol admin pasa; sin sesión no", () => {
  expect(canSendInvoiceEmail(user([], "admin"))).toBe(true);
  expect(canSendInvoiceEmail(null)).toBe(false);
  expect(canSendInvoiceEmail(undefined)).toBe(false);
});

test("misma regla de permiso que «Enviar CFDI» para quien ve Facturación", () => {
  const stamped = {
    id: 1,
    folio: "F-1",
    activo: true,
    estatus: "Emitida",
    cfdi_uuid: "UUID",
    cfdi_pendiente: false,
    cfdi_cancelado: false,
  };
  for (const permissions of [
    ["R-CONTABILIDAD-FACTURACION"],
    ["R-CONTABILIDAD-FACTURACION", "E-FIN-FACTURAS"],
    ["R-CONTABILIDAD"],
    ["R-CONTABILIDAD", "E-FIN-FACTURAS"],
  ]) {
    const cfdiOffered = getInvoiceCfdiEmailAvailability(stamped as never, user(permissions)).state !== "hidden";
    expect(canSendInvoiceEmail(user(permissions))).toBe(cfdiOffered);
  }
});
