import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { QueryClient, type QueryKey } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SessionProvider } from "next-auth/react";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import {
  getColumns,
  getSupplierInvoiceHeaderFilters,
} from "@/src/features/supplier-invoices/components/SupplierInvoiceColumns";
import { SUPPLIER_INVOICES_TABLE } from "@/src/features/supplier-invoices/constants/supplierInvoicesTable";
import { writeAdjustedSupplierInvoice } from "@/src/features/supplier-invoices/hooks/useAjustarFacturaMaquila";
import { writeSupplierInvoiceStatus } from "@/src/features/supplier-invoices/hooks/useUpdateSupplierInvoice";
import { supplierInvoiceDetailKey } from "@/src/features/supplier-invoices/hooks/useSupplierInvoiceDetail";
import { supplierInvoicesListKey } from "@/src/features/supplier-invoices/hooks/useSupplierInvoices";
import type {
  FacturaProveedor,
  FacturaProveedorLigera,
} from "@/src/features/supplier-invoices/interfaces/supplier-invoice.interface";
import { motivoBloqueoRegistro } from "@/src/features/supplier-invoices/schemas/supplier-invoice.schema";
import { getSupplierInvoicesLigeras } from "@/src/features/supplier-invoices/services/actions";
import { supplierInvoiceCancelDialogContent } from "@/src/features/supplier-invoices/utils/supplierInvoiceCancelAction";
import { SUPPLIER_INVOICE_EXPORT_COLUMNS } from "@/src/features/supplier-invoices/utils/supplierInvoiceExport";
import {
  supplierInvoicePartidasCount,
  supplierInvoiceRelatedDocument,
} from "@/src/features/supplier-invoices/utils/supplierInvoiceLabels";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1010: filtros en la URL, columnas, exportación, regla de registro y caché
 * del listado ligero de facturas de proveedor. Mismo molde que
 * `cxp-list-filters.spec.ts`.
 */

const ligera = (overrides: Partial<FacturaProveedorLigera> = {}): FacturaProveedorLigera => ({
  id: 1266,
  empresa: 1,
  sucursal: 1,
  proveedor: 8,
  oc: 517,
  oc_folio: "OC-00004-2026",
  salida_maquila: null,
  salida_maquila_folio: null,
  recepcion: 1173,
  recepcion_folio: "RC-00044",
  moneda: 1,
  proveedor_nombre: "PRUEBA",
  moneda_codigo: "MXN",
  tipo_cambio: null,
  fecha_emision: "2026-11-26",
  fecha_vencimiento: "2026-12-26",
  folio: "EC950-PAGOAPLICADO",
  subtotal: "100.00",
  descuento: "0.00",
  impuestos: "16.00",
  total: "116.00",
  estatus: "Registrada",
  observaciones: null,
  activo: true,
  created_at: null,
  updated_at: null,
  tiene_pdf_adjunto: true,
  pdf_adjunto_nombre: "factura.pdf",
  responsable: 4,
  responsable_nombre: "Luis Ceja",
  motivo_cancelacion: "",
  fecha_cancelacion: null,
  cancelado_por: null,
  cancelado_por_nombre: null,
  num_partidas: 1,
  ...overrides,
});

/** La de maquila: sin OC, con SM, sin responsable, sin folio y sin PDF. */
const maquila = ligera({
  id: 1267,
  oc: null,
  oc_folio: null,
  salida_maquila: 35,
  salida_maquila_folio: "SM-00016",
  recepcion: 1211,
  recepcion_folio: "RC-00072",
  folio: null,
  estatus: "Borrador",
  fecha_vencimiento: null,
  tiene_pdf_adjunto: false,
  pdf_adjunto_nombre: null,
  responsable: null,
  responsable_nombre: null,
  proveedor_nombre: null,
  moneda_codigo: null,
});

const completa = (base: FacturaProveedorLigera, precio = "10.00"): FacturaProveedor => {
  const { num_partidas: _num, ...rest } = base;
  void _num;
  return {
    ...rest,
    factura_proveedor_detalles: [
      {
        id: 111,
        factura_proveedor: base.id,
        oc_detalle: null,
        recepcion_detalle: 1300,
        producto: 6002,
        cantidad: "1.00",
        precio_unitario: precio,
        descuento: "0.00",
        impuesto: "0.00",
        subtotal: precio,
        total: precio,
      },
    ],
  };
};

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(SUPPLIER_INVOICES_TABLE, (key) => params.get(key)).filters;
  };

  test("lee fechas, proveedor, responsable y SM con los nombres del backend", () => {
    expect(
      read("fecha_inicio=2026-11-01&fecha_fin=2026-11-30&proveedor=8&responsable=4&salida_maquila=35"),
    ).toEqual({
      fecha_inicio: "2026-11-01",
      fecha_fin: "2026-11-30",
      proveedor: 8,
      responsable: 4,
      salida_maquila: 35,
    });
  });

  test("cada valor inválido se descarta por separado y un rango invertido, entero", () => {
    expect(read("responsable=abc&proveedor=8&salida_maquila=0")).toEqual({ proveedor: 8 });
    expect(read("fecha_inicio=2026-11-30&fecha_fin=2026-11-01&responsable=4")).toEqual({ responsable: 4 });
  });

  test("ni el estatus ni `?factura=` son filtros: el estatus no se valida allá y la factura solo abre su detalle", () => {
    expect(read("estatus=Borrador&factura=1267")).toEqual({});
  });

  test("viajan como parámetros del listado LIGERO, con su llave propia", async () => {
    const originalGet = v1_api.get;
    const calls: unknown[] = [];
    v1_api.get = (async (url: string, config: unknown) => {
      calls.push([url, config]);
      return { data: [] };
    }) as typeof v1_api.get;
    try {
      await getSupplierInvoicesLigeras({ ligero: true, proveedor: 8, responsable: 4 });
    } finally {
      v1_api.get = originalGet;
    }
    expect(calls).toEqual([
      ["/finanzas/facturas-proveedor/", { params: { ligero: true, proveedor: 8, responsable: 4 } }],
    ]);
    expect(supplierInvoicesListKey()).toEqual(["facturas-proveedor", "list", { ligero: true }]);
    expect(supplierInvoicesListKey({ responsable: 4 })).toEqual([
      "facturas-proveedor",
      "list",
      { ligero: true, responsable: 4 },
    ]);
  });
});

test.describe("columnas", () => {
  const rows = [ligera(), maquila, ligera({ id: 5, estatus: "Cancelada", tiene_pdf_adjunto: false })];
  const { column, options, matching, cellText } = harness(
    withHeaderFilters(
      getColumns() as ColumnDef<FacturaProveedorLigera, unknown>[],
      rows,
      getSupplierInvoiceHeaderFilters(),
    ),
    rows,
  );
  const idOf = (definition: ColumnDef<FacturaProveedorLigera>) =>
    definition.id ?? (definition as { accessorKey?: string }).accessorKey ?? "";

  test("visibles y ocultas, en el orden acordado", () => {
    const columns = getColumns();
    const ids = (hidden: boolean) => columns.filter((c) => Boolean(c.meta?.hiddenByDefault) === hidden).map(idOf);
    expect(ids(false)).toEqual([
      "fecha_emision",
      "folio",
      "proveedor_nombre",
      "subtotal",
      "impuestos",
      "total",
      "responsable_nombre",
    ]);
    expect(ids(true).sort()).toEqual(
      ["estatus", "relacionado", "recepcion_folio", "fecha_vencimiento", "moneda_codigo"].sort(),
    );
  });

  test("estatus y PDF filtran desde su encabezado; proveedor y responsable, no (van en la barra)", () => {
    expect(options("fecha_emision").map((o) => o.label)).toEqual(["Todos", "Borrador", "Registrada", "Cancelada"]);
    expect(matching("fecha_emision", "Borrador").map((r) => r.id)).toEqual([1267]);
    expect(options("folio").map((o) => o.label)).toEqual(["Todos", "Con PDF", "Sin PDF"]);
    expect(matching("folio", "sin_pdf").map((r) => r.id)).toEqual([1267, 5]);
    expect(column("proveedor_nombre").meta?.headerFilter).toBeUndefined();
    expect(column("responsable_nombre").meta?.headerFilter).toBeUndefined();
  });

  test("un campo vacío nunca es null: si no, la columna sale de la búsqueda", () => {
    for (const definition of getColumns()) {
      const id = idOf(definition);
      // Campos que nunca llegan nulos (`recepcion_folio` es NOT NULL) e importes (`amountColumn`).
      if (["fecha_emision", "estatus", "recepcion_folio", "subtotal", "impuestos", "total"].includes(id)) continue;
      expect(typeof cellText(id, maquila), id).toBe("string");
    }
    expect(cellText("folio", maquila)).toBe("#1267");
    expect(cellText("relacionado", maquila)).toBe("SM-00016");
    expect(cellText("responsable_nombre", maquila)).toBe("");
  });

  const renderCell = (id: string, row: FacturaProveedorLigera, permissions: string[]) => {
    const cell = column(id).cell as (context: unknown) => ReactNode;
    const session = { expires: "2099-01-01T00:00:00.000Z", user: { role: "user", permissions } };
    return renderToStaticMarkup(
      createElement(
        SessionProvider,
        { session } as unknown as Parameters<typeof SessionProvider>[0],
        toReactElement(cell({ row: { original: row }, getValue: () => cellText(id, row) }) as never),
      ),
    );
  };

  test("la OC enlaza a su detalle con el proveedor (el «Volver») y lleva el estatus al lado", () => {
    const html = renderCell("fecha_emision", ligera(), ["R-CONTABILIDAD", "R-COMPRAS-OC"]);
    expect(html).toContain(
      'href="/procurement/purchase-orders/517?from=supplier-invoices&amp;proveedor=8"',
    );
    expect(html).toContain("OC-00004-2026");
    expect(html).toContain("26 nov 2026");
    expect(html).toContain("Registrada");
  });

  test("sin acceso a las OC, la OC es texto", () => {
    const html = renderCell("fecha_emision", ligera(), ["R-CONTABILIDAD"]);
    expect(html).toContain("OC-00004-2026");
    expect(html).not.toContain("href=");
  });

  test("la SM es texto aunque haya acceso: no tiene página propia", () => {
    const html = renderCell("fecha_emision", maquila, ["R-CONTABILIDAD", "R-COMPRAS-OC", "R-PRODUCCION-OP"]);
    expect(html).toContain("SM-00016");
    expect(html).toContain("Borrador");
    expect(html).not.toContain("href=");
  });

  test("sin responsable (maquila) se ve «—»", () => {
    expect(renderCell("responsable_nombre", maquila, [])).toContain("—");
  });
});

test.describe("documento relacionado", () => {
  test("OC con folio enlazable; sin folio (otra empresa) se nombra por id y no enlaza", () => {
    expect(supplierInvoiceRelatedDocument(ligera())).toEqual({
      kind: "oc",
      id: 517,
      label: "OC-00004-2026",
      linkable: true,
    });
    expect(supplierInvoiceRelatedDocument(ligera({ oc_folio: null }))).toEqual({
      kind: "oc",
      id: 517,
      label: "OC #517",
      linkable: false,
    });
  });

  test("la de maquila se relaciona con su SM, o `SM #id` si no llegó el folio", () => {
    expect(supplierInvoiceRelatedDocument(maquila)).toEqual({ kind: "sm", label: "SM-00016" });
    expect(supplierInvoiceRelatedDocument({ ...maquila, salida_maquila_folio: null })).toEqual({
      kind: "sm",
      label: "SM #35",
    });
  });
});

test.describe("exportación", () => {
  const exported = (row: FacturaProveedorLigera) =>
    Object.fromEntries(SUPPLIER_INVOICE_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)]));

  test("una columna por dato, en el orden acordado", () => {
    expect(SUPPLIER_INVOICE_EXPORT_COLUMNS.map((c) => c.header)).toEqual([
      "Fecha",
      "OC / SM",
      "Estatus",
      "Factura",
      "PDF",
      "Recepción",
      "Proveedor",
      "Vencimiento",
      "Subtotal",
      "IVA",
      "Total",
      "Moneda",
      "Responsable",
    ]);
    // Con descuento, subtotal + IVA no da el total: cada uno sale tal cual.
    expect(exported(ligera({ subtotal: "120.00", descuento: "20.00" }))).toEqual({
      Fecha: "26 nov 2026",
      "OC / SM": "OC-00004-2026",
      Estatus: "Registrada",
      Factura: "EC950-PAGOAPLICADO",
      PDF: "Con PDF",
      Recepción: "RC-00044",
      Proveedor: "PRUEBA",
      Vencimiento: "26 dic 2026",
      Subtotal: "120",
      IVA: "16",
      Total: "116",
      Moneda: "MXN",
      Responsable: "Luis Ceja",
    });
  });

  test("lo que falta sale vacío o con su id, nunca «null»", () => {
    expect(exported(maquila)).toMatchObject({
      "OC / SM": "SM-00016",
      Factura: "#1267",
      PDF: "Sin PDF",
      Proveedor: "Proveedor #8",
      Vencimiento: "",
      Moneda: "",
      Responsable: "",
    });
  });
});

test.describe("partidas y registro", () => {
  test("el registro se bloquea con `num_partidas` en cero, igual que con las partidas mismas", () => {
    const base = { folio: "F-1", fecha_vencimiento: "2026-12-31", observaciones: null, total: "116.00" };
    expect(motivoBloqueoRegistro({ ...base, num_partidas: 0 })?.tipo).toBe("sin_partidas");
    expect(motivoBloqueoRegistro({ ...base, num_partidas: 3 })).toBeNull();
    expect(motivoBloqueoRegistro({ ...base, factura_proveedor_detalles: [] })?.tipo).toBe("sin_partidas");
    expect(motivoBloqueoRegistro({ ...base, factura_proveedor_detalles: [{}] })).toBeNull();
    // La fila ligera tal cual (la etiqueta del menú «Registrar (…)»).
    expect(motivoBloqueoRegistro(maquila)?.tipo).toBe("sin_vencimiento");
    expect(motivoBloqueoRegistro(ligera({ estatus: "Borrador", num_partidas: 0 }))?.tipo).toBe("sin_partidas");
  });

  test("las partidas del detalle mandan sobre `num_partidas`; sin ninguna de las dos, no se sabe", () => {
    expect(supplierInvoicePartidasCount({ num_partidas: 4 })).toBe(4);
    expect(supplierInvoicePartidasCount({ num_partidas: 4, factura_proveedor_detalles: [] })).toBe(0);
    expect(supplierInvoicePartidasCount({})).toBeNull();
  });
});

test.describe("caché del ajuste de maquila", () => {
  const LIGHT_ALL: QueryKey = supplierInvoicesListKey();
  const LIGHT_SM: QueryKey = supplierInvoicesListKey({ salida_maquila: 35 });
  const FULL_BY_RECEPCION: QueryKey = ["facturas-proveedor", { recepcion: 1211 }];
  const DETAIL = supplierInvoiceDetailKey(1267);
  const OTHER_DETAIL = supplierInvoiceDetailKey(1266);

  const seeded = () => {
    const client = new QueryClient();
    client.setQueryData(LIGHT_ALL, [ligera(), maquila]);
    client.setQueryData(LIGHT_SM, [maquila]);
    client.setQueryData(FULL_BY_RECEPCION, [completa(maquila)]);
    client.setQueryData(DETAIL, completa(maquila));
    client.setQueryData(OTHER_DETAIL, completa(ligera()));
    return client;
  };

  test("las listas ligeras reciben los importes nuevos SIN partidas y conservan `num_partidas`", () => {
    const client = seeded();
    const ajustada = { ...completa(maquila, "16.00"), subtotal: "16.00", total: "16.00" };
    writeAdjustedSupplierInvoice(client, ajustada);
    for (const key of [LIGHT_ALL, LIGHT_SM]) {
      const row = (client.getQueryData(key) as FacturaProveedorLigera[]).find((f) => f.id === 1267);
      expect(row?.total, JSON.stringify(key)).toBe("16.00");
      expect(row?.num_partidas).toBe(1);
      expect(row).not.toHaveProperty("factura_proveedor_detalles");
    }
    // La otra factura de la lista ligera no se toca.
    expect((client.getQueryData(LIGHT_ALL) as FacturaProveedorLigera[])[0]).toEqual(ligera());
  });

  test("el detalle y los listados COMPLETOS reciben la factura completa; otro detalle, nada", () => {
    const client = seeded();
    const ajustada = completa(maquila, "16.00");
    writeAdjustedSupplierInvoice(client, ajustada);
    expect(client.getQueryData(DETAIL)).toEqual(ajustada);
    expect((client.getQueryData(FULL_BY_RECEPCION) as FacturaProveedor[])[0]).toEqual(ajustada);
    expect(client.getQueryData(OTHER_DETAIL)).toEqual(completa(ligera()));
  });

  test("sin detalle en caché no lo crea", () => {
    const client = new QueryClient();
    client.setQueryData(LIGHT_ALL, [maquila]);
    writeAdjustedSupplierInvoice(client, completa(maquila, "16.00"));
    expect(client.getQueryCache().find({ queryKey: DETAIL })).toBeUndefined();
  });
});

test.describe("caché de la cancelación", () => {
  test("escribe solo los campos de la cancelación en las filas ligeras y en el detalle", async () => {
    const client = new QueryClient();
    const key = supplierInvoicesListKey();
    client.setQueryData(key, [ligera()]);
    client.setQueryData(supplierInvoiceDetailKey(1266), completa(ligera()));
    const content = supplierInvoiceCancelDialogContent({ id: 1266, folio: "EC950-PAGOAPLICADO", oc: 517 });
    const result = {
      ...completa(ligera(), "999.00"),
      estatus: "Cancelada",
      motivo_cancelacion: "prueba",
      total: "999.00",
    };
    await content.action.applyResult?.(client, result as FacturaProveedor);
    const row = (client.getQueryData(key) as FacturaProveedorLigera[])[0];
    expect(row.estatus).toBe("Cancelada");
    expect(row.motivo_cancelacion).toBe("prueba");
    expect(row.total).toBe("116.00");
    expect(row).not.toHaveProperty("factura_proveedor_detalles");
    const detail = client.getQueryData(supplierInvoiceDetailKey(1266)) as FacturaProveedor;
    expect(detail.estatus).toBe("Cancelada");
    expect(detail.total).toBe("116.00");
    expect(detail.factura_proveedor_detalles[0].precio_unitario).toBe("10.00");
  });
});

test.describe("caché de registrar (EC-927)", () => {
  test("escribe solo el estatus en las listas ligeras y completas y en el detalle", async () => {
    const client = new QueryClient();
    const light = supplierInvoicesListKey();
    const full: QueryKey = ["facturas-proveedor", { proveedor: 8, estatus: "Registrada" }];
    const borrador = ligera({ estatus: "Borrador" });
    client.setQueryData(light, [borrador]);
    client.setQueryData(full, [completa(borrador)]);
    client.setQueryData(supplierInvoiceDetailKey(1266), completa(borrador));
    const respuesta = { ...completa(borrador, "999.00"), estatus: "Registrada" as const, total: "999.00" };
    await writeSupplierInvoiceStatus(client, respuesta);
    const row = (client.getQueryData(light) as FacturaProveedorLigera[])[0];
    expect(row.estatus).toBe("Registrada");
    expect(row.total).toBe("116.00");
    expect(row).not.toHaveProperty("factura_proveedor_detalles");
    expect((client.getQueryData(full) as FacturaProveedor[])[0].estatus).toBe("Registrada");
    const detail = client.getQueryData(supplierInvoiceDetailKey(1266)) as FacturaProveedor;
    expect(detail.estatus).toBe("Registrada");
    expect(detail.factura_proveedor_detalles[0].precio_unitario).toBe("10.00");
  });

  test("sin detalle en caché no lo crea", async () => {
    const client = new QueryClient();
    await writeSupplierInvoiceStatus(client, { id: 7, estatus: "Registrada" });
    expect(client.getQueryCache().find({ queryKey: supplierInvoiceDetailKey(7) })).toBeUndefined();
  });
});
