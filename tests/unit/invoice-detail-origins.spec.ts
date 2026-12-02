import { expect, test } from "@playwright/test";
import {
  INVOICE_DETAIL_ORIGINS,
  invoiceDetailHref,
  resolveInvoiceBack,
} from "@/src/features/invoicing/constants/invoiceDetailOrigins";
import { canAccessRoute } from "@/src/utils/routeAccess";

/** EC-1003: "Volver" del detalle de factura según su origen. */

const FACTURACION = { href: "/finance/invoicing", label: "Volver a Facturación" };

const canOpenWith = (...permissions: string[]) => (pathname: string) =>
  canAccessRoute(pathname, { role: "user", permissions });

// `resolveInvoiceBack` no es un mapa tipado: un origen que falte ahí compila y
// vuelve a Facturación. Esta prueba recorre TODOS, así que falla con el próximo.
for (const origin of INVOICE_DETAIL_ORIGINS.filter((value) => value !== "invoicing")) {
  test(`el origen "${origin}" tiene su propio Volver`, () => {
    const back = resolveInvoiceBack({ from: origin, pedido: "2129" }, () => true);
    expect(back).not.toEqual(FACTURACION);
  });
}

test("desde notas de crédito vuelve a su listado", () => {
  expect(invoiceDetailHref(94, "credit-notes")).toBe("/finance/invoicing/94?from=credit-notes");
  expect(resolveInvoiceBack({ from: "credit-notes" }, canOpenWith("R-CONTABILIDAD"))).toEqual({
    href: "/finance/credit-notes",
    label: "Volver a Notas de crédito",
  });
});

test("sin acceso a notas de crédito vuelve a Facturación", () => {
  expect(
    resolveInvoiceBack({ from: "credit-notes" }, canOpenWith("R-CONTABILIDAD-FACTURACION")),
  ).toEqual(FACTURACION);
});

test("desde cobros vuelve a su listado o, sin acceso, a Facturación (EC-1005)", () => {
  expect(invoiceDetailHref(75, "collections")).toBe("/finance/invoicing/75?from=collections");
  expect(resolveInvoiceBack({ from: "collections" }, canOpenWith("R-CONTABILIDAD-CXC"))).toEqual({
    href: "/finance/collections",
    label: "Volver a Cobros",
  });
  expect(
    resolveInvoiceBack({ from: "collections" }, canOpenWith("R-CONTABILIDAD-FACTURACION")),
  ).toEqual(FACTURACION);
});

test("desde pólizas vuelve a su listado o, sin acceso, a Facturación (EC-1006)", () => {
  expect(invoiceDetailHref(75, "polizas")).toBe("/finance/invoicing/75?from=polizas");
  expect(resolveInvoiceBack({ from: "polizas" }, canOpenWith("R-CONTABILIDAD"))).toEqual({
    href: "/finance/polizas",
    label: "Volver a Pólizas",
  });
  expect(
    resolveInvoiceBack({ from: "polizas" }, canOpenWith("R-CONTABILIDAD-FACTURACION")),
  ).toEqual(FACTURACION);
});

test("desde CxC vuelve a su listado o, sin acceso, a Facturación (EC-1008)", () => {
  expect(invoiceDetailHref(75, "accounts-receivable")).toBe(
    "/finance/invoicing/75?from=accounts-receivable",
  );
  expect(
    resolveInvoiceBack({ from: "accounts-receivable" }, canOpenWith("R-CONTABILIDAD-CXC")),
  ).toEqual({ href: "/finance/accounts-receivable", label: "Volver a Cuentas por cobrar" });
  expect(
    resolveInvoiceBack({ from: "accounts-receivable" }, canOpenWith("R-CONTABILIDAD-FACTURACION")),
  ).toEqual(FACTURACION);
});

test("sin origen o con uno desconocido vuelve a Facturación", () => {
  expect(resolveInvoiceBack({}, () => true)).toEqual(FACTURACION);
  expect(resolveInvoiceBack({ from: "https://example.com" }, () => true)).toEqual(FACTURACION);
});
