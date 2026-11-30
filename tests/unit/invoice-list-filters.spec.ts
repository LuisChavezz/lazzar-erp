import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import {
  getInvoiceColumns,
  getInvoiceHeaderFilters,
} from "@/src/features/invoicing/components/InvoiceColumns";
import { INVOICES_TABLE } from "@/src/features/invoicing/constants/invoicesTable";
import type { InvoiceListRow } from "@/src/features/invoicing/interfaces/invoice.interface";
import { INVOICE_EXPORT_COLUMNS } from "@/src/features/invoicing/utils/invoiceExport";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { harness } from "./support/headerFilterHarness";

/** EC-1002: filtros del listado de facturas en la URL, encabezados y exportación. */

const read = (query: string) => {
  const params = new URLSearchParams(query);
  return readServerTableState(INVOICES_TABLE, (key) => params.get(key)).filters;
};

test.describe("filtros del listado de facturas en la URL", () => {
  test("lee los cuatro con los nombres del backend", () => {
    expect(read("fecha_desde=2026-10-01&fecha_hasta=2026-10-31&cliente=5&vendedor=8")).toEqual({
      fecha_desde: "2026-10-01",
      fecha_hasta: "2026-10-31",
      cliente: 5,
      vendedor: 8,
    });
  });

  test("cada valor inválido se descarta por separado", () => {
    expect(read("cliente=abc&vendedor=8")).toEqual({ vendedor: 8 });
    expect(read("fecha_desde=2026-13-45&fecha_hasta=2026-10-31")).toEqual({ fecha_hasta: "2026-10-31" });
    expect(read("fecha_desde=20261001&cliente=0&vendedor=-1")).toEqual({});
  });

  test("un rango invertido descarta las dos fechas y nada más", () => {
    expect(read("fecha_desde=2026-10-31&fecha_hasta=2026-10-01&cliente=5")).toEqual({ cliente: 5 });
  });
});

test.describe("urlFiltersMatch", () => {
  const filters = { cliente: 5, fecha_desde: "2026-10-01" };

  test("compara los filtros, sin importar el orden ni los parámetros ajenos", () => {
    expect(urlFiltersMatch(INVOICES_TABLE, filters, "?fecha_desde=2026-10-01&x=1&cliente=5")).toBe(true);
    expect(urlFiltersMatch(INVOICES_TABLE, {}, "")).toBe(true);
  });

  test("un valor inválido en la URL cuenta como ausente", () => {
    expect(urlFiltersMatch(INVOICES_TABLE, {}, "?cliente=abc")).toBe(true);
  });

  test("detecta un filtro cambiado, agregado o quitado", () => {
    expect(urlFiltersMatch(INVOICES_TABLE, filters, "?cliente=6&fecha_desde=2026-10-01")).toBe(false);
    expect(urlFiltersMatch(INVOICES_TABLE, filters, "?cliente=5&fecha_desde=2026-10-01&vendedor=8")).toBe(false);
    expect(urlFiltersMatch(INVOICES_TABLE, filters, "?cliente=5")).toBe(false);
  });
});

const invoice = (overrides: Partial<InvoiceListRow> = {}): InvoiceListRow => ({
  id: 1,
  folio: "F-00001",
  estatus: "Emitida",
  fecha_emision: "2026-10-01",
  fecha_vencimiento: "2026-10-31",
  pedido: 10,
  pedido_folio: "P-00010",
  cliente: 5,
  cliente_nombre: "ACME",
  vendedor: 8,
  vendedor_nombre: "Ana Ruiz",
  cantidad: 2,
  precio_unitario: "50.00",
  subtotal: "100.00",
  impuestos: "0.00",
  total: "100.00",
  moneda: 1,
  moneda_nombre: "MXN",
  activo: true,
  cfdi_uuid: null,
  cfdi_cancelacion_solicitada: false,
  cfdi_cancelacion_motivo: null,
  cfdi_cancelado: false,
  cfdi_pendiente: false,
  ...overrides,
});

test("cliente y vendedor no filtran desde el encabezado; estatus y CFDI sí", () => {
  const rows = [invoice()];
  const columns = withHeaderFilters(
    getInvoiceColumns() as ColumnDef<InvoiceListRow, unknown>[],
    rows,
    getInvoiceHeaderFilters(),
  );
  const { column, options } = harness(columns, rows);
  expect(column("cliente_nombre").meta?.headerFilter).toBeUndefined();
  expect(column("vendedor_nombre").meta?.headerFilter).toBeUndefined();
  expect(options("fecha_emision").map((option) => option.label)).toEqual([
    "Todos",
    "Borrador",
    "Emitida",
    "Cancelada",
  ]);
  expect(options("folio").length).toBeGreaterThan(1);
});

test.describe("exportación de facturas", () => {
  const exported = (row: InvoiceListRow) =>
    Object.fromEntries(INVOICE_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)]));

  test("incluye el vencimiento, vacío si no hay", () => {
    expect(exported(invoice()).Vencimiento).toBe("31 oct 2026");
    expect(exported(invoice({ fecha_vencimiento: null })).Vencimiento).toBe("");
  });

  test("un importe nulo sale vacío y un cero, como cero", () => {
    const row = invoice({ total: null as unknown as string });
    expect(exported(row)).toMatchObject({ Subtotal: "100", IVA: "0", Total: "" });
  });
});
