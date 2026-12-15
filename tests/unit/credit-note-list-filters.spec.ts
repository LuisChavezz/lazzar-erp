import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { SessionProvider } from "next-auth/react";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import {
  getCreditNoteColumns,
  getCreditNoteHeaderFilters,
} from "@/src/features/credit-notes/components/CreditNoteColumns";
import { CREDIT_NOTES_TABLE } from "@/src/features/credit-notes/constants/creditNotesTable";
import type { NotaCreditoListRow } from "@/src/features/credit-notes/interfaces/credit-note.interface";
import { getNotasCredito } from "@/src/features/credit-notes/services/actions";
import { CREDIT_NOTE_EXPORT_COLUMNS } from "@/src/features/credit-notes/utils/creditNoteExport";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { toReactElement } from "./support/pwJsx";

/** EC-1003: filtros en la URL, columnas y exportación del listado de notas de crédito. */

const nota = (overrides: Partial<NotaCreditoListRow> = {}): NotaCreditoListRow => ({
  id: 29,
  factura: 102,
  factura_folio: "F-00094",
  factura_uuid: null,
  cliente: 5,
  cliente_nombre: "ACME",
  fecha_emision: "2026-10-01",
  folio: "NC-29",
  motivo: "Devolución",
  subtotal: "100.00",
  impuestos: "16.00",
  total: "116.00",
  estatus: "Emitida",
  observaciones: null,
  created_at: null,
  updated_at: null,
  cfdi_uuid: null,
  facturama_id: null,
  cfdi_fecha_timbrado: null,
  cfdi_pendiente: false,
  nota_credito_detalles: [],
  moneda: 1,
  moneda_nombre: "MXN",
  tipo_cambio: "1.000000",
  vendedor: 8,
  vendedor_nombre: "Ana Ruiz",
  ...overrides,
});

/** Una nota con `null` en todo lo que el backend puede mandar vacío. */
const sparse = nota({
  factura_folio: null,
  cliente_nombre: null,
  fecha_emision: null,
  folio: null,
  motivo: null,
  moneda_nombre: null,
  tipo_cambio: null,
  vendedor: null,
  vendedor_nombre: null,
});

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(CREDIT_NOTES_TABLE, (key) => params.get(key)).filters;
  };

  test("lee los cuatro con los nombres del backend", () => {
    expect(read("fecha_inicio=2026-10-01&fecha_fin=2026-10-31&cliente=5&vendedor=8")).toEqual({
      fecha_inicio: "2026-10-01",
      fecha_fin: "2026-10-31",
      cliente: 5,
      vendedor: 8,
    });
  });

  test("cada valor inválido se descarta por separado", () => {
    expect(read("cliente=abc&vendedor=8")).toEqual({ vendedor: 8 });
    expect(read("fecha_inicio=20261001&fecha_fin=2026-10-31&cliente=0&vendedor=-1")).toEqual({
      fecha_fin: "2026-10-31",
    });
  });

  test("un rango invertido descarta las dos fechas y nada más", () => {
    expect(read("fecha_inicio=2026-10-31&fecha_fin=2026-10-01&cliente=5")).toEqual({ cliente: 5 });
  });

  test("viajan como parámetros de la petición", async () => {
    const originalGet = v1_api.get;
    const calls: unknown[] = [];
    v1_api.get = (async (url: string, config: unknown) => {
      calls.push([url, config]);
      return { data: [] };
    }) as typeof v1_api.get;
    try {
      await getNotasCredito({ fecha_inicio: "2026-10-01", vendedor: 8 });
    } finally {
      v1_api.get = originalGet;
    }
    expect(calls).toEqual([
      ["/finanzas/notas-credito/", { params: { fecha_inicio: "2026-10-01", vendedor: 8 } }],
    ]);
  });
});

test.describe("columnas", () => {
  const rows = [sparse, nota()];
  const { column, options, matching, cellText } = harness(
    withHeaderFilters(
      getCreditNoteColumns() as ColumnDef<NotaCreditoListRow, unknown>[],
      rows,
      getCreditNoteHeaderFilters(),
    ),
    rows,
  );
  const idOf = (definition: ColumnDef<NotaCreditoListRow>) =>
    definition.id ?? (definition as { accessorKey?: string }).accessorKey ?? "";

  test("visibles y ocultas, en el orden acordado", () => {
    const columns = getCreditNoteColumns();
    const ids = (hidden: boolean) =>
      columns.filter((c) => Boolean(c.meta?.hiddenByDefault) === hidden).map(idOf);
    expect(ids(false)).toEqual([
      "fecha_emision",
      "folio",
      "cliente_nombre",
      "subtotal",
      "impuestos",
      "total",
      "vendedor_nombre",
    ]);
    expect(ids(true).sort()).toEqual(
      ["estatus", "cfdi", "factura_folio", "motivo", "moneda_nombre"].sort(),
    );
  });

  test("estatus y CFDI filtran desde su encabezado; cliente y vendedor, no", () => {
    expect(options("fecha_emision").map((option) => option.label)).toEqual([
      "Todos",
      "Borrador",
      "Emitida",
      "Cancelada",
    ]);
    expect(options("folio").map((option) => option.label)).toEqual([
      "Todos",
      "Timbrada",
      "Sin timbrar",
      "Timbrado pendiente",
      "Cancelación solicitada",
      "Cancelado ante el SAT",
    ]);
    expect(column("cliente_nombre").meta?.headerFilter).toBeUndefined();
    expect(column("vendedor_nombre").meta?.headerFilter).toBeUndefined();
    expect(matching("fecha_emision", "Emitida")).toHaveLength(2);
    expect(matching("folio", "timbrada")).toHaveLength(0);
  });

  test("un campo vacío nunca es null: si no, la columna sale de la búsqueda", () => {
    for (const definition of getCreditNoteColumns()) {
      const id = idOf(definition);
      if (id === "estatus") continue; // Nunca llega vacío (`accessorKey`).
      expect(typeof cellText(id, sparse), id).toBe("string");
    }
    expect(cellText("folio", sparse)).toBe("#29");
    expect(cellText("factura_folio", sparse)).toBe("Factura #102");
    expect(cellText("cliente_nombre", sparse)).toBe("Cliente #5");
    expect(cellText("motivo", nota())).toBe("Devolución");
  });

  const renderFirstCell = (permissions: string[]) => {
    const cell = column("fecha_emision").cell as (context: unknown) => ReactNode;
    const session = { expires: "2099-01-01T00:00:00.000Z", user: { role: "user", permissions } };
    return renderToStaticMarkup(
      createElement(
        SessionProvider,
        { session } as unknown as Parameters<typeof SessionProvider>[0],
        toReactElement(cell({ row: { original: nota() } }) as never),
      ),
    );
  };

  test("la factura enlaza a su detalle, con origen, y lleva el estatus al lado", () => {
    const html = renderFirstCell(["R-CONTABILIDAD"]);
    expect(html).toContain('href="/finance/invoicing/102?from=credit-notes"');
    expect(html).toContain("F-00094");
    expect(html).toContain("01 oct 2026");
    expect(html).toContain("Emitida");
  });

  test("sin acceso a Facturación, la factura es texto", () => {
    const html = renderFirstCell([]);
    expect(html).toContain("F-00094");
    expect(html).not.toContain("href=");
  });
});

test.describe("exportación", () => {
  const exported = (row: NotaCreditoListRow) =>
    Object.fromEntries(CREDIT_NOTE_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)]));

  test("una columna por dato, en el orden acordado", () => {
    expect(CREDIT_NOTE_EXPORT_COLUMNS.map((c) => c.header)).toEqual([
      "Fecha",
      "Factura",
      "Estatus",
      "Nota",
      "CFDI",
      "Cliente",
      "Motivo",
      "Subtotal",
      "IVA",
      "Total",
      "Moneda",
      "Vendedor",
    ]);
    expect(exported(nota({ cfdi_uuid: "UUID-1", moneda_nombre: "USD" }))).toEqual({
      Fecha: "01 oct 2026",
      Factura: "F-00094",
      Estatus: "Emitida",
      Nota: "NC-29",
      CFDI: "Timbrada",
      Cliente: "ACME",
      Motivo: "Devolución",
      Subtotal: "100",
      IVA: "16",
      Total: "116",
      Moneda: "USD",
      Vendedor: "Ana Ruiz",
    });
  });

  test("lo que falta sale vacío o con su id, nunca «null»", () => {
    expect(exported(sparse)).toMatchObject({
      Fecha: "",
      Factura: "Factura #102",
      Nota: "#29",
      Cliente: "Cliente #5",
      Motivo: "",
      Moneda: "",
      Vendedor: "",
    });
  });

  test("los importes van como llegan: un cero es cero y uno ausente, vacío", () => {
    const row = nota({ subtotal: "0.00", impuestos: null as unknown as string });
    expect(exported(row)).toMatchObject({ Subtotal: "0", IVA: "", Total: "116" });
  });
});
