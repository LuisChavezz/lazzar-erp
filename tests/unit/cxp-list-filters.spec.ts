import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import type { ColumnDef } from "@tanstack/react-table";
import { MutationObserver, QueryClient, type QueryKey } from "@tanstack/react-query";
import { SessionProvider } from "next-auth/react";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import {
  CXP_AMOUNT_SIZES,
  getAccountsPayableHeaderFilters,
  getColumns,
} from "@/src/features/accounts-payable/components/AccountsPayableColumns";
import { ACCOUNTS_PAYABLE_TABLE } from "@/src/features/accounts-payable/constants/accountsPayableTable";
import { deleteCuentaPorPagarMutationOptions } from "@/src/features/accounts-payable/hooks/useDeleteCuentaPorPagar";
import { cuentaPorPagarDetailKey } from "@/src/features/accounts-payable/hooks/useCuentaPorPagarDetail";
import type {
  CuentaPorPagar,
  CuentaPorPagarRow,
} from "@/src/features/accounts-payable/interfaces/accounts-payable.interface";
import { getCuentasPorPagar } from "@/src/features/accounts-payable/services/actions";
import { mapCuentaPorPagarToRow } from "@/src/features/accounts-payable/utils/accounts-payable.utils";
import { CXP_EXPORT_COLUMNS } from "@/src/features/accounts-payable/utils/cxpExport";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { toReactElement } from "./support/pwJsx";

/** EC-1009: filtros en la URL, columnas, exportación y caché del listado de CxP. */

const TODAY = "2026-11-20";

const raw = (overrides: Partial<CuentaPorPagar> = {}): CuentaPorPagar => ({
  id: 12,
  empresa: 1,
  proveedor: 8,
  factura_proveedor: 14,
  proveedor_nombre: "PRUEBA",
  factura_proveedor_folio: "TEST-FOL-190",
  moneda_id: 1,
  moneda_codigo: "MXN",
  tipo_cambio: null,
  sucursal_id: 3,
  sucursal_nombre: "Matriz",
  sucursal_codigo: "MTZ",
  fecha_emision: "2026-10-14",
  fecha_vencimiento: "2026-11-15",
  total: "636.84",
  saldo: "636.84",
  estatus: "Pendiente",
  total_pagado: "0.00",
  tiene_pagos: false,
  subtotal: "549.00",
  descuento: "0.00",
  impuestos: "87.84",
  responsable: 5,
  responsable_nombre: "Ana Ruiz",
  fecha_ultimo_pago: null,
  observaciones: null,
  created_at: "2026-10-14T10:00:00Z",
  updated_at: "2026-10-14T10:00:00Z",
  ...overrides,
});

const cuenta = (overrides: Partial<CuentaPorPagar> = {}): CuentaPorPagarRow =>
  mapCuentaPorPagarToRow(raw(overrides), TODAY);

/** Una CxP con `null` en todo lo que el backend puede mandar vacío (factura de otra empresa, maquila). */
const sparse = cuenta({
  id: 11,
  proveedor_nombre: null,
  factura_proveedor_folio: null,
  moneda_codigo: null,
  fecha_vencimiento: null,
  estatus: "Cancelada",
  subtotal: null,
  descuento: null,
  impuestos: null,
  responsable: null,
  responsable_nombre: null,
  sucursal_id: null,
  sucursal_nombre: null,
  sucursal_codigo: null,
});

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(ACCOUNTS_PAYABLE_TABLE, (key) => params.get(key)).filters;
  };

  test("lee los cuatro con los nombres del backend", () => {
    expect(read("fecha_inicio=2026-10-01&fecha_fin=2026-10-31&proveedor=8&responsable=5")).toEqual({
      fecha_inicio: "2026-10-01",
      fecha_fin: "2026-10-31",
      proveedor: 8,
      responsable: 5,
    });
  });

  test("cada valor inválido se descarta por separado y un rango invertido, entero", () => {
    expect(read("responsable=abc&proveedor=8")).toEqual({ proveedor: 8 });
    expect(read("fecha_inicio=2026-10-31&fecha_fin=2026-10-01&responsable=5")).toEqual({
      responsable: 5,
    });
  });

  test("el estatus no es filtro de URL: el backend no valida `?estatus=`", () => {
    expect(read("estatus=Pendiente")).toEqual({});
  });

  test("viajan como parámetros de la petición", async () => {
    const originalGet = v1_api.get;
    const calls: unknown[] = [];
    v1_api.get = (async (url: string, config: unknown) => {
      calls.push([url, config]);
      return { data: [] };
    }) as typeof v1_api.get;
    try {
      await getCuentasPorPagar({ fecha_inicio: "2026-10-01", responsable: 5 });
    } finally {
      v1_api.get = originalGet;
    }
    expect(calls).toEqual([
      ["/finanzas/cuentas-por-pagar/", { params: { fecha_inicio: "2026-10-01", responsable: 5 } }],
    ]);
  });
});

test.describe("columnas", () => {
  const rows = [sparse, cuenta(), cuenta({ id: 13, fecha_vencimiento: "2026-12-01" })];
  const { column, options, matching, cellText } = harness(
    withHeaderFilters(
      getColumns() as ColumnDef<CuentaPorPagarRow, unknown>[],
      rows,
      getAccountsPayableHeaderFilters(),
    ),
    rows,
  );
  const idOf = (definition: ColumnDef<CuentaPorPagarRow>) =>
    definition.id ?? (definition as { accessorKey?: string }).accessorKey ?? "";

  test("visibles y ocultas, en el orden acordado", () => {
    const columns = getColumns();
    const ids = (hidden: boolean) =>
      columns.filter((c) => Boolean(c.meta?.hiddenByDefault) === hidden).map(idOf);
    expect(ids(false)).toEqual([
      "fecha_emision",
      "id",
      "proveedor_nombre",
      "fecha_vencimiento",
      "subtotal",
      "descuento",
      "impuestos",
      "total",
      "saldo",
      "responsable_nombre",
    ]);
    expect(ids(true).sort()).toEqual(
      ["estatus", "factura_proveedor_folio", "moneda_codigo", "sucursal_nombre"].sort(),
    );
  });

  test("estatus y vencimiento filtran desde su encabezado; proveedor y responsable, no", () => {
    expect(options("fecha_emision").map((option) => option.label)).toEqual([
      "Todos",
      "Pendiente",
      "Parcial",
      "Pagada",
      "Cancelada",
    ]);
    expect(column("proveedor_nombre").meta?.headerFilter).toBeUndefined();
    expect(column("responsable_nombre").meta?.headerFilter).toBeUndefined();
    expect(options("fecha_vencimiento").map((option) => option.label)).toEqual([
      "Todos",
      "Vencida",
      "Al corriente",
      "Cerrada",
    ]);
    // `sparse` (11) está Cancelada; 12 venció hace 5 días; 13 vence después.
    expect(matching("fecha_vencimiento", "vencida").map((r) => r.id)).toEqual([12]);
    expect(matching("fecha_vencimiento", "al_corriente").map((r) => r.id)).toEqual([13]);
    expect(matching("fecha_vencimiento", "cerrada").map((r) => r.id)).toEqual([11]);
  });

  test("la sucursal filtra desde su encabezado por id, con «Sin sucursal» (EC-1033)", () => {
    const filas = [sparse, cuenta(), cuenta({ id: 13, sucursal_id: 4, sucursal_nombre: "Norte" })];
    const sucursal = harness(
      withHeaderFilters(
        getColumns() as ColumnDef<CuentaPorPagarRow, unknown>[],
        filas,
        getAccountsPayableHeaderFilters(),
      ),
      filas,
    );
    const opciones = sucursal.options("sucursal_nombre");
    expect(opciones.map((option) => option.label)).toEqual(["Todos", "Sin sucursal", "Matriz", "Norte"]);
    const value = (label: string) => opciones.find((option) => option.label === label)?.value ?? "";
    expect(sucursal.matching("sucursal_nombre", value("Norte")).map((r) => r.id)).toEqual([13]);
    expect(sucursal.matching("sucursal_nombre", value("Sin sucursal")).map((r) => r.id)).toEqual([11]);
    // La búsqueda lee el nombre; sin sucursal, nada inventado.
    expect(sucursal.cellText("sucursal_nombre", cuenta())).toBe("Matriz");
    expect(sucursal.cellText("sucursal_nombre", sparse)).toBe("");
  });

  test("vencida con la regla de `?vencidas=`: estricta, con saldo y sin cancelar", () => {
    expect(cuenta({ fecha_vencimiento: TODAY }).esta_vencida).toBe(false);
    expect(cuenta({ fecha_vencimiento: "2026-11-19" }).esta_vencida).toBe(true);
    expect(cuenta({ fecha_vencimiento: "2026-11-19", saldo: "0.00", estatus: "Pagada" }).esta_vencida).toBe(false);
    expect(cuenta({ fecha_vencimiento: "2026-11-19", estatus: "Cancelada" }).esta_vencida).toBe(false);
    expect(cuenta({ fecha_vencimiento: null }).esta_vencida).toBe(false);
    expect(cuenta().dias_vencido).toBe(5);
  });

  test("un campo vacío nunca es null: si no, la columna sale de la búsqueda", () => {
    for (const definition of getColumns()) {
      const id = idOf(definition);
      if (id === "estatus" || id === "fecha_emision" || id === "id") continue;
      expect(typeof cellText(id, sparse), id).toBe("string");
    }
    expect(cellText("factura_proveedor_folio", sparse)).toBe("Factura #14");
    expect(cellText("proveedor_nombre", sparse)).toBe("Proveedor #8");
    expect(cellText("responsable_nombre", sparse)).toBe("");
  });

  // La factura es un `FolioLink` (EC-1071): enlaza solo si la sesión abre
  // Facturas de proveedor, así que la celda se pinta con una sesión de Finanzas.
  const financeSession = {
    expires: "2099-01-01T00:00:00.000Z",
    user: { id: "1", role: "user", permissions: ["R-CONTABILIDAD"] },
  };
  const renderCell = (id: string, row: CuentaPorPagarRow) => {
    const cell = column(id).cell as (context: unknown) => ReactNode;
    return renderToStaticMarkup(
      createElement(
        SessionProvider,
        { session: financeSession } as Parameters<typeof SessionProvider>[0],
        createElement(
          "div",
          null,
          toReactElement(
            cell({ row: { original: row }, getValue: () => cellText(id, row) }) as never,
          ),
        ),
      ),
    );
  };

  test("la factura abre su diálogo en Facturas de proveedor y lleva el estatus al lado", () => {
    const html = renderCell("fecha_emision", cuenta());
    expect(html).toContain('href="/finance/supplier-invoices?proveedor=8&amp;factura=14"');
    expect(html).toContain("TEST-FOL-190");
    expect(html).toContain("14 oct 2026");
    expect(html).toContain("Pendiente");
  });

  test("con folio `null` (de otra empresa), la factura es texto", () => {
    const html = renderCell("fecha_emision", sparse);
    expect(html).toContain("Factura #14");
    expect(html).not.toContain("href=");
  });

  test("con folio en blanco, enlaza a su diálogo como `Factura #N`", () => {
    for (const folio of ["", "   "]) {
      const row = cuenta({ factura_proveedor_folio: folio });
      const html = renderCell("fecha_emision", row);
      expect(html).toContain('href="/finance/supplier-invoices?proveedor=8&amp;factura=14"');
      expect(html).toContain("Factura #14");
      expect(cellText("factura_proveedor_folio", row)).toBe("Factura #14");
      expect(Object.fromEntries(CXP_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)])).Factura).toBe(
        "Factura #14",
      );
    }
  });

  test("el vencimiento lleva debajo su situación", () => {
    expect(renderCell("fecha_vencimiento", cuenta())).toContain("5 días vencida");
    expect(renderCell("fecha_vencimiento", cuenta({ fecha_vencimiento: "2026-11-19" }))).toContain(
      "1 día vencida",
    );
    expect(renderCell("fecha_vencimiento", rows[2])).toContain("Al corriente");
    const cancelada = renderCell("fecha_vencimiento", sparse);
    expect(cancelada).not.toContain("Al corriente");
    expect(cancelada).not.toContain("vencida");
  });

  test("sin responsable (maquila, sin OC) se ve «—»; sin importes, también", () => {
    expect(renderCell("responsable_nombre", sparse)).toContain("—");
    expect(renderCell("subtotal", sparse)).toContain("—");
    expect(renderCell("descuento", sparse)).toContain("—");
    expect(renderCell("impuestos", sparse)).toContain("—");
    expect(renderCell("subtotal", cuenta({ subtotal: "0.00" }))).toContain("0.00");
    expect(renderCell("descuento", cuenta())).toContain("0.00");
  });

  test("con descuento, Subtotal − Descuento + IVA da el Total que manda el backend", () => {
    const row = cuenta({ subtotal: "600.00", descuento: "50.00", impuestos: "86.84" });
    expect(renderCell("subtotal", row)).toContain("600.00");
    expect(renderCell("descuento", row)).toContain("50.00");
    expect(renderCell("impuestos", row)).toContain("86.84");
    expect(renderCell("total", row)).toContain("636.84");
  });

  test("los importes y Responsable llevan relleno compacto, con su ancho; las visibles suman 1217px", () => {
    const columns = getColumns();
    const compact = Object.fromEntries(
      columns.filter((c) => c.meta?.compactPadding).map((c) => [idOf(c), c.size]),
    );
    // Responsable cede ancho a Fecha / Factura (EC-1070).
    expect(compact).toEqual({ ...CXP_AMOUNT_SIZES, responsable_nombre: 108 });
    // 1217px: el contenedor de la tabla a 1440 px (EC-1008, EC-1028, EC-1070).
    const visibleWidth = columns
      .filter((c) => !c.meta?.hiddenByDefault)
      .reduce((sum, c) => sum + (c.size ?? 0), 0);
    expect(visibleWidth).toBe(1217);
  });
});

test.describe("exportación", () => {
  const exported = (row: CuentaPorPagarRow) =>
    Object.fromEntries(CXP_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)]));

  test("una columna por dato, en el orden acordado", () => {
    expect(CXP_EXPORT_COLUMNS.map((c) => c.header)).toEqual([
      "Fecha",
      "Factura",
      "Estatus",
      "CxP",
      "Proveedor",
      "Sucursal",
      "Vencimiento",
      "Situación",
      "Subtotal",
      "Descuento",
      "IVA",
      "Total",
      "Saldo",
      "Moneda",
      "Responsable",
    ]);
    // Con descuento, cada importe sale tal cual: 600 − 50 + 86.84 = 636.84.
    expect(
      exported(cuenta({ subtotal: "600.00", descuento: "50.00", impuestos: "86.84", saldo: "16.00" })),
    ).toEqual({
      Fecha: "14 oct 2026",
      Factura: "TEST-FOL-190",
      Estatus: "Pendiente",
      CxP: "#12",
      Proveedor: "PRUEBA",
      Sucursal: "Matriz",
      Vencimiento: "15 nov 2026",
      Situación: "5 días vencida",
      Subtotal: "600",
      Descuento: "50",
      IVA: "86.84",
      Total: "636.84",
      Saldo: "16",
      Moneda: "MXN",
      Responsable: "Ana Ruiz",
    });
  });

  test("lo que falta sale vacío o con su id, nunca «null»", () => {
    expect(exported(sparse)).toMatchObject({
      Factura: "Factura #14",
      Proveedor: "Proveedor #8",
      Sucursal: "",
      Vencimiento: "",
      Situación: "",
      Subtotal: "",
      Descuento: "",
      IVA: "",
      Moneda: "",
      Responsable: "",
    });
  });
});

test.describe("caché del borrado", () => {
  const ALL: QueryKey = ["cuentas-por-pagar", "list", {}];
  const BY_PROVEEDOR: QueryKey = ["cuentas-por-pagar", "list", { proveedor: 8 }];
  const PAGOS_SELECTOR: QueryKey = ["cuentas-por-pagar", 8];
  const DETAIL = cuentaPorPagarDetailKey(12);
  const OTHER_DETAIL = cuentaPorPagarDetailKey(13);

  const seeded = () => {
    const client = new QueryClient();
    client.setQueryData(ALL, [raw({ id: 13 }), raw(), raw({ id: 4 })]);
    client.setQueryData(BY_PROVEEDOR, [raw(), raw({ id: 4 })]);
    client.setQueryData(PAGOS_SELECTOR, [raw({ id: 4 }), raw()]);
    client.setQueryData(DETAIL, raw({ observaciones: "del detalle" }));
    client.setQueryData(OTHER_DETAIL, raw({ id: 13 }));
    return client;
  };

  const axiosError = (status: number) =>
    new AxiosError("fail", String(status), undefined, undefined, {
      status,
      statusText: "",
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: {},
    });

  const runDelete = async (client: QueryClient, result: "ok" | number) => {
    const originalDelete = v1_api.delete;
    const seen: { [key: string]: unknown } = {};
    v1_api.delete = (async () => {
      // Lo que hay en caché mientras el DELETE está en vuelo (el optimista).
      seen.all = client.getQueryData(ALL);
      seen.selector = client.getQueryData(PAGOS_SELECTOR);
      seen.detail = client.getQueryData(DETAIL);
      if (result === "ok") return { data: undefined };
      throw axiosError(result);
    }) as typeof v1_api.delete;
    try {
      await new MutationObserver(client, deleteCuentaPorPagarMutationOptions(client))
        .mutate(12)
        .catch(() => undefined);
    } finally {
      v1_api.delete = originalDelete;
    }
    return seen;
  };

  const invalidated = (client: QueryClient, key: QueryKey) =>
    client.getQueryCache().find({ queryKey: key, exact: true })?.state.isInvalidated;

  test("quita la cuenta de los arreglos (listas y selector de Pagos) y no toca el detalle", async () => {
    const client = seeded();
    const seen = await runDelete(client, "ok");
    expect((seen.all as CuentaPorPagar[]).map((c) => c.id)).toEqual([13, 4]);
    expect((seen.selector as CuentaPorPagar[]).map((c) => c.id)).toEqual([4]);
    expect(seen.detail).toEqual(raw({ observaciones: "del detalle" }));
    expect((client.getQueryData(BY_PROVEEDOR) as CuentaPorPagar[]).map((c) => c.id)).toEqual([4]);
  });

  test("tras el éxito invalida todo el prefijo menos el detalle borrado", async () => {
    const client = seeded();
    await runDelete(client, "ok");
    expect(invalidated(client, ALL)).toBe(true);
    expect(invalidated(client, BY_PROVEEDOR)).toBe(true);
    expect(invalidated(client, PAGOS_SELECTOR)).toBe(true);
    expect(invalidated(client, OTHER_DETAIL)).toBe(true);
    expect(invalidated(client, DETAIL)).toBe(false);
  });

  test("si falla, la cuenta vuelve a SU lugar en cada arreglo y se relee también su detalle", async () => {
    const client = seeded();
    await runDelete(client, 500);
    expect((client.getQueryData(ALL) as CuentaPorPagar[]).map((c) => c.id)).toEqual([13, 12, 4]);
    expect((client.getQueryData(PAGOS_SELECTOR) as CuentaPorPagar[]).map((c) => c.id)).toEqual([4, 12]);
    expect(client.getQueryData(DETAIL)).toEqual(raw({ observaciones: "del detalle" }));
    expect(invalidated(client, DETAIL)).toBe(true);
  });

  test("un 404 no la devuelve: ya no existe", async () => {
    const client = seeded();
    await runDelete(client, 404);
    expect((client.getQueryData(ALL) as CuentaPorPagar[]).map((c) => c.id)).toEqual([13, 4]);
  });
});
