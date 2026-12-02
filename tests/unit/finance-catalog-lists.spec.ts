import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { getBanks } from "@/src/features/banks/services/actions";
import type { Banco } from "@/src/features/banks/interfaces/bank.interface";
import {
  BANK_ACCOUNT_HEADER_FILTERS,
  getColumns as getBankAccountColumns,
} from "@/src/features/bank-accounts/components/BankAccountColumns";
import type { CuentaBancaria } from "@/src/features/bank-accounts/interfaces/bank-account.interface";
import { getBankAccounts } from "@/src/features/bank-accounts/services/actions";
import { BANK_ACCOUNT_EXPORT_COLUMNS } from "@/src/features/bank-accounts/utils/bankAccountExport";
import { bankSelectorOptions } from "@/src/features/bank-accounts/utils/bankSelectorOptions";
import {
  CHART_OF_ACCOUNT_HEADER_FILTERS,
  getColumns as getChartOfAccountColumns,
} from "@/src/features/chart-of-accounts/components/ChartOfAccountColumns";
import type { CuentaContable } from "@/src/features/chart-of-accounts/interfaces/chart-of-account.interface";
import { getChartOfAccounts } from "@/src/features/chart-of-accounts/services/actions";
import { getCostCenters } from "@/src/features/cost-centers/services/actions";
import {
  ACCOUNTING_CUSTOMERS_TABLE,
  accountingCustomerListParams,
} from "@/src/features/accounting-customers/constants/accountingCustomersTable";
import { getAccountingCustomers } from "@/src/features/accounting-customers/services/actions";
import { buildListCsv } from "@/src/utils/listExport";
import {
  readServerTableState,
  serializeServerTableFilters,
} from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1011: los listados de los catálogos de Finanzas. Los filtros de encabezado
 * son en memoria (el listado se pide completo, sin parámetros); solo Clientes
 * lleva su estatus en la URL y al servidor.
 */

/** Sustituye `v1_api.get` y devuelve las peticiones que hizo `run`. */
const captureGets = async (run: () => Promise<unknown>) => {
  const original = v1_api.get;
  const calls: { url: string; params: unknown }[] = [];
  v1_api.get = (async (url: string, config?: { params?: unknown }) => {
    calls.push({ url, params: config?.params });
    return { data: [] };
  }) as typeof v1_api.get;
  try {
    await run();
  } finally {
    v1_api.get = original;
  }
  return calls;
};

test.describe("peticiones de los listados", () => {
  test("los cuatro catálogos se piden completos, sin parámetros", async () => {
    const calls = await captureGets(async () => {
      await getBanks();
      await getBankAccounts();
      await getChartOfAccounts();
      await getCostCenters();
    });
    expect(calls).toEqual([
      { url: "/finanzas/bancos/", params: undefined },
      { url: "/finanzas/cuentas-bancarias/", params: undefined },
      { url: "/finanzas/cuentas-contables/", params: undefined },
      { url: "/finanzas/centros-costo/", params: undefined },
    ]);
  });

  test("Clientes: activos sin parámetro; bajas con activo=false", async () => {
    const calls = await captureGets(async () => {
      for (const query of ["", "activo=true", "activo=false", "activo=abc"]) {
        const params = new URLSearchParams(query);
        const { filters } = readServerTableState(ACCOUNTING_CUSTOMERS_TABLE, (key) => params.get(key));
        const listParams = accountingCustomerListParams(filters);
        await getAccountingCustomers({ activo: listParams.activo !== false });
      }
    });
    expect(calls.map((call) => call.params)).toEqual([
      undefined,
      undefined,
      { activo: "false" },
      undefined,
    ]);
  });
});

test.describe("Clientes: estatus en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(ACCOUNTING_CUSTOMERS_TABLE, (key) => params.get(key)).filters;
  };

  test("lee activo=false como bajas y descarta lo que no sea true/false", () => {
    expect(read("")).toEqual({});
    expect(read("activo=false")).toEqual({ activo: false });
    expect(read("activo=true")).toEqual({ activo: true });
    for (const value of ["0", "1", "no", "%20", "FALSE"]) expect(read(`activo=${value}`), value).toEqual({});
  });

  test("escribe solo activo=false; la vista de activos deja la URL limpia", () => {
    expect(serializeServerTableFilters(ACCOUNTING_CUSTOMERS_TABLE, { activo: false })).toEqual({
      activo: "false",
    });
    expect(serializeServerTableFilters(ACCOUNTING_CUSTOMERS_TABLE, {})).toEqual({});
  });

  test("activo=true y la URL limpia comparten llave (los mismos parámetros)", () => {
    expect(accountingCustomerListParams({})).toEqual({});
    expect(accountingCustomerListParams({ activo: true })).toEqual({});
    expect(accountingCustomerListParams({ activo: false })).toEqual({ activo: false });
  });
});

const banco = (id: number, activo: boolean, nombre: string | null = `BANCO ${id}`, codigo: string | null = null): Banco =>
  ({ id, activo, nombre, codigo }) as Banco;

test.describe("selector de banco de una cuenta", () => {
  const banks = [banco(1, true, "BBVA", "012"), banco(2, false, "HSBC"), banco(3, true, null)];

  test("ofrece solo los activos", () => {
    expect(bankSelectorOptions(banks, [0])).toEqual([
      { value: 1, label: "012 — BBVA" },
      { value: 3, label: "Banco #3" },
    ]);
  });

  test("el banco ya elegido sigue visible aunque esté inactivo", () => {
    expect(bankSelectorOptions(banks, [2])).toEqual([
      { value: 1, label: "012 — BBVA" },
      { value: 2, label: "HSBC (inactivo)" },
      { value: 3, label: "Banco #3" },
    ]);
  });

  test("uno elegido que el catálogo ya no trae se agrega con su respaldo, solo si hay respaldo", () => {
    expect(bankSelectorOptions(banks, [9], (id) => `Banco de la cuenta #${id}`).at(-1)).toEqual({
      value: 9,
      label: "Banco de la cuenta #9",
    });
    expect(bankSelectorOptions(banks, [9]).map((o) => o.value)).toEqual([1, 3]);
  });
});

const cuenta = (id: number, values: Partial<CuentaBancaria> = {}): CuentaBancaria =>
  ({
    id,
    empresa: 1,
    banco: 1,
    moneda: 1,
    banco_nombre: "BBVA",
    moneda_codigo: "MXN",
    alias: `CUENTA ${id}`,
    titular: null,
    sucursal_bancaria: null,
    numero_cuenta: "0123",
    clabe: null,
    numero_cliente: null,
    convenio: null,
    fecha_apertura: "2026-01-15",
    saldo_actual: "1500.50",
    observaciones: null,
    activo: true,
    created_at: null,
    updated_at: null,
    ...values,
  }) as CuentaBancaria;

test.describe("cuentas bancarias: saldo, filtros y exportación", () => {
  const rows = [
    cuenta(1),
    cuenta(2, { moneda: 2, moneda_codigo: "USD", saldo_actual: "-20.00", banco: 2, banco_nombre: "HSBC" }),
    cuenta(3, { moneda: 7, moneda_codigo: null, saldo_actual: "99.90", activo: false }),
  ];
  const columns = withHeaderFilters(
    getBankAccountColumns(),
    rows,
    BANK_ACCOUNT_HEADER_FILTERS,
  ) as ColumnDef<CuentaBancaria, unknown>[];
  const { column, matching } = harness(columns, rows);
  const saldo = (row: CuentaBancaria) =>
    renderToStaticMarkup(
      toReactElement(
        (column("saldo_actual").cell as (context: unknown) => ReactNode)({ row: { original: row } }) as never,
      ),
    ).replace(/<[^>]+>/g, "");

  test("el saldo va en la moneda de su fila y sin símbolo si la moneda es desconocida", () => {
    expect(saldo(rows[0])).toContain("1,500.50");
    expect(saldo(rows[1])).toContain("20.00");
    expect(saldo(rows[1])).toContain("USD");
    expect(saldo(rows[2])).toBe("99.90");
    expect(saldo(rows[2])).not.toContain("$");
  });

  test("filtra en memoria por estatus, banco y moneda (por id)", () => {
    expect(matching("alias", "no").map((r) => r.id)).toEqual([3]);
    expect(matching("banco", "2").map((r) => r.id)).toEqual([2]);
    expect(matching("moneda_codigo", "7").map((r) => r.id)).toEqual([3]);
  });

  test("la exportación lleva el saldo como número junto a la moneda de su fila", () => {
    const csv = buildListCsv(BANK_ACCOUNT_EXPORT_COLUMNS, rows).replace(/^﻿/, "");
    const [header, ...lines] = csv.split("\n");
    expect(header).toBe("Alias,Banco,Titular,No. de cuenta,CLABE,Apertura,Saldo actual,Moneda,Estatus");
    expect(lines[0]).toContain(",1500.5,MXN,Activo");
    expect(lines[1]).toContain(",-20,USD,Activo");
    // Moneda desconocida: vacía, nunca un "MXN" supuesto.
    expect(lines[2]).toMatch(/,99\.9,,Inactivo$/);
  });
});

test("plan de cuentas: los filtros de encabezado son solo estatus y tipo", () => {
  const rows = [
    { id: 1, codigo: "100", nombre: "CAJA", tipo: "Activo", nivel: 1, activo: true, acepta_movimientos: true },
    { id: 2, codigo: "200", nombre: "PROVEEDORES", tipo: "Pasivo", nivel: 1, activo: false, acepta_movimientos: false },
  ] as CuentaContable[];
  const columns = withHeaderFilters(
    getChartOfAccountColumns(),
    rows,
    CHART_OF_ACCOUNT_HEADER_FILTERS,
  ) as ColumnDef<CuentaContable, unknown>[];
  expect(Object.keys(CHART_OF_ACCOUNT_HEADER_FILTERS).sort()).toEqual(["nombre", "tipo"]);
  const { matching } = harness(columns, rows);
  expect(matching("tipo", "Pasivo").map((r) => r.id)).toEqual([2]);
  expect(matching("nombre", "si").map((r) => r.id)).toEqual([1]);
  // La columna de movimientos sigue, sin filtro.
  expect(columns.find((c) => c.id === "acepta_movimientos")?.meta?.headerFilter).toBeUndefined();
});
