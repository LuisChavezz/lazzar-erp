import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { SessionProvider } from "next-auth/react";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import {
  CXC_AMOUNT_SIZES,
  getAccountsReceivableColumns,
  getAccountsReceivableHeaderFilters,
} from "@/src/features/accounts-receivable/components/AccountsReceivableColumns";
import { ACCOUNTS_RECEIVABLE_TABLE } from "@/src/features/accounts-receivable/constants/accountsReceivableTable";
import type {
  CuentaPorCobrarList,
  CuentaPorCobrarRow,
} from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { getCuentasPorCobrar } from "@/src/features/accounts-receivable/services/actions";
import {
  mapCuentaToRow,
  readFailedAfterMount,
} from "@/src/features/accounts-receivable/utils/accounts-receivable.utils";
import { CXC_EXPORT_COLUMNS } from "@/src/features/accounts-receivable/utils/cxcExport";
import { getCxcCfdiState } from "@/src/features/accounts-receivable/utils/cxcLabels";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { toReactElement } from "./support/pwJsx";

/** EC-1008: filtros en la URL, columnas y exportación del listado de CxC. */

const TODAY = "2026-11-20";

const cuenta = (overrides: Partial<CuentaPorCobrarList> = {}): CuentaPorCobrarRow =>
  mapCuentaToRow(
    {
      id: 22,
      empresa_id: 1,
      cliente: 5,
      cliente_nombre: "ACME",
      factura_id: 102,
      factura_folio: "F-00094",
      moneda_id: 1,
      moneda_codigo: "MXN",
      sucursal_id: 3,
      sucursal_nombre: "Matriz",
      sucursal_codigo: "MTZ",
      fecha_emision: "2026-10-01",
      fecha_vencimiento: "2026-11-15",
      total: "116.00",
      saldo: "116.00",
      estatus: "Pendiente",
      referencia: null,
      fecha_ultimo_pago: null,
      observaciones: null,
      created_at: "2026-10-01T10:00:00Z",
      updated_at: "2026-10-01T10:00:00Z",
      factura_cfdi_cancelado: false,
      factura_cfdi_cancelacion_solicitada: false,
      factura_cfdi_pendiente: false,
      subtotal: "100.00",
      descuento: "0.00",
      impuestos: "16.00",
      factura_cfdi_uuid: "UUID-1",
      vendedor: 8,
      vendedor_nombre: "Ana Ruiz",
      ...overrides,
    },
    TODAY,
  );

/** Una CxC con `null` en todo lo que el backend puede mandar vacío. */
const sparse = cuenta({
  id: 21,
  cliente_nombre: "",
  factura_folio: null,
  fecha_vencimiento: null,
  estatus: "Cancelada",
  subtotal: null,
  descuento: null,
  impuestos: null,
  factura_cfdi_uuid: null,
  factura_cfdi_cancelado: null as unknown as boolean,
  factura_cfdi_cancelacion_solicitada: null as unknown as boolean,
  factura_cfdi_pendiente: null as unknown as boolean,
  vendedor: null,
  vendedor_nombre: null,
  sucursal_id: null,
  sucursal_nombre: null,
  sucursal_codigo: null,
});

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(ACCOUNTS_RECEIVABLE_TABLE, (key) => params.get(key)).filters;
  };

  test("lee los cuatro con los nombres del backend", () => {
    expect(read("fecha_inicio=2026-10-01&fecha_fin=2026-10-31&cliente=5&vendedor=8")).toEqual({
      fecha_inicio: "2026-10-01",
      fecha_fin: "2026-10-31",
      cliente: 5,
      vendedor: 8,
    });
  });

  test("cada valor inválido se descarta por separado y un rango invertido, entero", () => {
    expect(read("cliente=abc&vendedor=8")).toEqual({ vendedor: 8 });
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
      await getCuentasPorCobrar({ fecha_inicio: "2026-10-01", vendedor: 8 });
    } finally {
      v1_api.get = originalGet;
    }
    expect(calls).toEqual([
      ["/finanzas/cuentas-por-cobrar/", { params: { fecha_inicio: "2026-10-01", vendedor: 8 } }],
    ]);
  });
});

test.describe("columnas", () => {
  const rows = [sparse, cuenta(), cuenta({ id: 23, fecha_vencimiento: "2026-12-01" })];
  const { column, options, matching, cellText } = harness(
    withHeaderFilters(
      getAccountsReceivableColumns() as ColumnDef<CuentaPorCobrarRow, unknown>[],
      rows,
      getAccountsReceivableHeaderFilters(),
    ),
    rows,
  );
  const idOf = (definition: ColumnDef<CuentaPorCobrarRow>) =>
    definition.id ?? (definition as { accessorKey?: string }).accessorKey ?? "";

  test("visibles y ocultas, en el orden acordado", () => {
    const columns = getAccountsReceivableColumns();
    const ids = (hidden: boolean) =>
      columns.filter((c) => Boolean(c.meta?.hiddenByDefault) === hidden).map(idOf);
    expect(ids(false)).toEqual([
      "fecha_emision",
      "folio_cxc",
      "cliente_nombre",
      "fecha_vencimiento",
      "subtotal",
      "descuento",
      "impuestos",
      "total",
      "saldo",
      "vendedor_nombre",
    ]);
    expect(ids(true).sort()).toEqual(
      ["estatus", "cfdi", "factura_folio", "moneda_codigo", "sucursal_nombre"].sort(),
    );
  });

  test("la sucursal filtra desde su encabezado por id, con «Sin sucursal» (EC-1033)", () => {
    // `sucursal` es la copia de `sucursal_id` que leen la columna y el filtro.
    expect(rows.map((r) => r.sucursal)).toEqual([null, 3, 3]);
    const opciones = options("sucursal_nombre");
    expect(opciones.map((option) => option.label)).toEqual(["Todos", "Sin sucursal", "Matriz"]);
    const value = (label: string) => opciones.find((option) => option.label === label)?.value ?? "";
    expect(matching("sucursal_nombre", value("Matriz")).map((r) => r.id)).toEqual([22, 23]);
    expect(matching("sucursal_nombre", value("Sin sucursal")).map((r) => r.id)).toEqual([21]);
    expect(cellText("sucursal_nombre", cuenta())).toBe("Matriz");
    expect(cellText("sucursal_nombre", sparse)).toBe("");
  });

  test("solo Cliente y los importes llevan relleno compacto, con su ancho; las visibles suman 1217px", () => {
    const columns = getAccountsReceivableColumns();
    const compact = Object.fromEntries(
      columns.filter((c) => c.meta?.compactPadding).map((c) => [idOf(c), c.size]),
    );
    expect(compact).toEqual({ ...CXC_AMOUNT_SIZES, cliente_nombre: 91 });
    expect(Object.keys(CXC_AMOUNT_SIZES).sort()).toEqual(
      ["subtotal", "descuento", "impuestos", "total", "saldo"].sort(),
    );
    for (const c of columns) {
      if (!(idOf(c) in compact)) expect(c.meta?.compactPadding).toBeUndefined();
    }
    // 1217px: el contenedor de la tabla a 1440 px (EC-1008, EC-1028, EC-1070).
    const visibleWidth = columns
      .filter((c) => !c.meta?.hiddenByDefault)
      .reduce((sum, c) => sum + (c.size ?? 0), 0);
    expect(visibleWidth).toBe(1217);
  });

  test("un importe que no cabe se trunca con el valor completo en title", () => {
    const total = getAccountsReceivableColumns().find((c) => idOf(c) === "total");
    const renderTotal = total?.cell as (context: { row: { original: CuentaPorCobrarRow } }) => ReactNode;
    const html = renderToStaticMarkup(
      toReactElement(renderTotal({ row: { original: cuenta({ total: "1250000.00" }) } }) as never),
    );
    expect(html).toContain('class="block truncate"');
    expect(html).toContain('title="$1,250,000.00"');
  });

  test("estatus y vencimiento filtran desde su encabezado; cliente y vendedor, no", () => {
    expect(options("fecha_emision").map((option) => option.label)).toEqual([
      "Todos",
      "Pendiente",
      "Parcial",
      "Pagada",
      "Cancelada",
    ]);
    expect(column("cliente_nombre").meta?.headerFilter).toBeUndefined();
    expect(column("vendedor_nombre").meta?.headerFilter).toBeUndefined();
    expect(options("fecha_vencimiento").map((option) => option.label)).toEqual([
      "Todos",
      "Vencida",
      "Al corriente",
      "Cerrada",
    ]);
    // `sparse` (21) está Cancelada; 22 venció hace 5 días; 23 vence después.
    expect(matching("fecha_vencimiento", "vencida").map((r) => r.id)).toEqual([22]);
    expect(matching("fecha_vencimiento", "al_corriente").map((r) => r.id)).toEqual([23]);
    expect(matching("fecha_vencimiento", "cerrada").map((r) => r.id)).toEqual([21]);
  });

  test("un campo vacío nunca es null: si no, la columna sale de la búsqueda", () => {
    for (const definition of getAccountsReceivableColumns()) {
      const id = idOf(definition);
      if (id === "estatus" || id === "fecha_emision" || id === "folio_cxc") continue;
      expect(typeof cellText(id, sparse), id).toBe("string");
    }
    expect(cellText("factura_folio", sparse)).toBe("Factura #102");
    expect(cellText("cliente_nombre", sparse)).toBe("Cliente #5");
    expect(cellText("cfdi", sparse)).toBe("");
    expect(cellText("cfdi", cuenta())).toBe("Timbrada");
  });

  test("el CFDI sigue la regla de Facturación y no se inventa si no viene", () => {
    expect(getCxcCfdiState(cuenta())).toBe("timbrada");
    expect(getCxcCfdiState(cuenta({ factura_cfdi_uuid: null }))).toBe("sin_timbrar");
    expect(getCxcCfdiState(cuenta({ factura_cfdi_cancelado: true }))).toBe("cancelado_sat");
    expect(getCxcCfdiState(sparse)).toBeNull();
  });

  const renderCell = (id: string, row: CuentaPorCobrarRow, permissions: string[]) => {
    const cell = column(id).cell as (context: unknown) => ReactNode;
    const session = { expires: "2099-01-01T00:00:00.000Z", user: { role: "user", permissions } };
    return renderToStaticMarkup(
      createElement(
        SessionProvider,
        { session } as unknown as Parameters<typeof SessionProvider>[0],
        toReactElement(cell({ row: { original: row } }) as never),
      ),
    );
  };

  test("la factura enlaza a su detalle, con origen, y lleva el estatus al lado", () => {
    const html = renderCell("fecha_emision", cuenta(), ["R-CONTABILIDAD"]);
    expect(html).toContain('href="/finance/invoicing/102?from=accounts-receivable"');
    expect(html).toContain("F-00094");
    expect(html).toContain("01 oct 2026");
    expect(html).toContain("Pendiente");
  });

  test("sin acceso a Facturación, la factura es texto", () => {
    const html = renderCell("fecha_emision", cuenta(), ["R-CONTABILIDAD-CXC"]);
    expect(html).toContain("F-00094");
    expect(html).not.toContain("href=");
  });

  test("sin datos de la factura (de otra empresa), es texto aunque haya acceso", () => {
    const html = renderCell("fecha_emision", sparse, ["R-CONTABILIDAD"]);
    expect(html).toContain("Factura #102");
    expect(html).not.toContain("href=");
  });

  test("el vencimiento lleva debajo su situación", () => {
    expect(renderCell("fecha_vencimiento", cuenta(), [])).toContain("5 días vencida");
    expect(renderCell("fecha_vencimiento", cuenta({ fecha_vencimiento: "2026-11-19" }), [])).toContain(
      "1 día vencida",
    );
    expect(renderCell("fecha_vencimiento", rows[2], [])).toContain("Al corriente");
    const cancelada = renderCell("fecha_vencimiento", sparse, []);
    expect(cancelada).not.toContain("Al corriente");
    expect(cancelada).not.toContain("vencida");
  });
});

test.describe("exportación", () => {
  const exported = (row: CuentaPorCobrarRow) =>
    Object.fromEntries(CXC_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)]));

  test("una columna por dato, en el orden acordado", () => {
    expect(CXC_EXPORT_COLUMNS.map((c) => c.header)).toEqual([
      "Fecha",
      "Factura",
      "Estatus",
      "CxC",
      "CFDI",
      "Cliente",
      "Sucursal",
      "Vencimiento",
      "Situación",
      "Subtotal",
      "Descuento",
      "IVA",
      "Total",
      "Saldo",
      "Moneda",
      "Vendedor",
    ]);
    expect(exported(cuenta({ moneda_codigo: "USD", saldo: "16.00" }))).toEqual({
      Fecha: "01 oct 2026",
      Factura: "F-00094",
      Estatus: "Pendiente",
      CxC: "CXC-00022",
      CFDI: "Timbrada",
      Cliente: "ACME",
      Sucursal: "Matriz",
      Vencimiento: "15 nov 2026",
      Situación: "5 días vencida",
      Subtotal: "100",
      Descuento: "0",
      IVA: "16",
      Total: "116",
      Saldo: "16",
      Moneda: "USD",
      Vendedor: "Ana Ruiz",
    });
  });

  test("el descuento sale en positivo, como lo manda el backend", () => {
    // nucleo-erp#1601: total = subtotal - descuento + impuestos.
    expect(
      exported(cuenta({ descuento: "10.00", total: "106.00", saldo: "106.00" })),
    ).toMatchObject({ Subtotal: "100", Descuento: "10", IVA: "16", Total: "106" });
  });

  test("lo que falta sale vacío o con su id, nunca «null»", () => {
    expect(exported(sparse)).toMatchObject({
      Factura: "Factura #102",
      CFDI: "",
      Cliente: "Cliente #5",
      Sucursal: "",
      Vencimiento: "",
      Situación: "",
      Subtotal: "",
      Descuento: "",
      IVA: "",
      Vendedor: "",
    });
  });
});

test.describe("selector de facturas de notas de crédito", () => {
  // Relee al abrirse (`refetchOnMount: "always"`): si esa lectura falla, el
  // selector muestra el error en lugar de la copia en caché.
  test("una relectura fallida de esta apertura cuenta como error", () => {
    expect(
      readFailedAfterMount({ isFetchedAfterMount: true, errorUpdatedAt: 2000, dataUpdatedAt: 1000 }),
    ).toBe(true);
  });

  test("un error de otra apertura, o anterior a los datos, no", () => {
    // Aún no responde la relectura de esta apertura: se ve la caché mientras tanto.
    expect(
      readFailedAfterMount({ isFetchedAfterMount: false, errorUpdatedAt: 2000, dataUpdatedAt: 1000 }),
    ).toBe(false);
    // La relectura respondió bien después del error.
    expect(
      readFailedAfterMount({ isFetchedAfterMount: true, errorUpdatedAt: 1000, dataUpdatedAt: 2000 }),
    ).toBe(false);
    expect(
      readFailedAfterMount({ isFetchedAfterMount: true, errorUpdatedAt: 0, dataUpdatedAt: 1000 }),
    ).toBe(false);
  });
});
