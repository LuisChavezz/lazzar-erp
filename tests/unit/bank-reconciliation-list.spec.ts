import { expect, test } from "@playwright/test";
import { CONCILIACIONES_TABLE } from "@/src/features/bank-reconciliations/constants/conciliacionesTable";
import type { ConciliacionBancaria } from "@/src/features/bank-reconciliations/interfaces/bank-reconciliation.interface";
import { conciliacionCuadra } from "@/src/features/bank-reconciliations/schemas/bank-reconciliation.schema";
import { getConciliacionExportColumns } from "@/src/features/bank-reconciliations/utils/bankReconciliationExport";
import { buildListCsv } from "@/src/utils/listExport";
import { readServerTableState } from "@/src/utils/serverTableParams";

/** EC-1007: filtros en la URL, cuadre y exportación del listado de conciliaciones. */

const conciliacion = (
  overrides: Partial<ConciliacionBancaria> = {},
): ConciliacionBancaria => ({
  id: 5,
  cuenta_bancaria: 3,
  cuenta_bancaria_alias: "QA CONCILIACION MXN",
  fecha_inicio: "2026-03-01",
  fecha_final: "2026-03-31",
  saldo_estado_cuenta: "9300.00",
  saldo_libros: "9419.00",
  diferencia: "-119.00",
  estatus: "Borrador",
  observaciones: null,
  created_at: null,
  updated_at: null,
  ...overrides,
});

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(CONCILIACIONES_TABLE, (key) => params.get(key))
      .filters;
  };

  test("lee cuenta y periodo con los nombres del backend", () => {
    expect(
      read("cuenta_bancaria=3&fecha_inicio=2026-01-15&fecha_fin=2026-02-10"),
    ).toEqual({
      cuenta_bancaria: 3,
      fecha_inicio: "2026-01-15",
      fecha_fin: "2026-02-10",
    });
  });

  test("los nombres viejos (cuenta, desde, hasta) ya no son filtros", () => {
    expect(read("cuenta=3&desde=2026-01-01&hasta=2026-01-31")).toEqual({});
  });

  test("una cuenta que no es un entero positivo se descarta", () => {
    for (const cuenta of ["0", "-3", "3.5", "abc", "3abc", ""]) {
      expect(read(`cuenta_bancaria=${cuenta}`), cuenta).toEqual({});
    }
  });

  test("una fecha imposible o mal formada se descarta", () => {
    for (const fecha of ["2026-02-30", "2026-13-01", "2026-1-01", "hoy"]) {
      expect(
        read(`cuenta_bancaria=3&fecha_inicio=${fecha}&fecha_fin=2026-03-31`),
        fecha,
      ).toEqual({
        cuenta_bancaria: 3,
        fecha_fin: "2026-03-31",
      });
    }
  });

  test("un rango invertido descarta ambas fechas", () => {
    expect(
      read("cuenta_bancaria=3&fecha_inicio=2026-03-31&fecha_fin=2026-03-01"),
    ).toEqual({
      cuenta_bancaria: 3,
    });
  });

  test("un rango de un solo día es válido", () => {
    expect(read("fecha_inicio=2026-03-01&fecha_fin=2026-03-01")).toEqual({
      fecha_inicio: "2026-03-01",
      fecha_fin: "2026-03-01",
    });
  });
});

test.describe("cuadre con la diferencia del backend", () => {
  test("cero y hasta un centavo, de cualquier signo, cuadra", () => {
    for (const diferencia of ["0.00", "0", "-0.00", "0.01", "-0.01"]) {
      expect(conciliacionCuadra(diferencia), diferencia).toBe(true);
    }
  });

  test("más de un centavo, de cualquier signo, no cuadra", () => {
    for (const diferencia of ["0.02", "-0.02", "-119.00", "9319.00"]) {
      expect(conciliacionCuadra(diferencia), diferencia).toBe(false);
    }
  });
});

test.describe("exportación", () => {
  const monedaDe = (id: number) => (id === 3 ? "MXN" : null);
  const columns = getConciliacionExportColumns(monedaDe);

  test("una columna por dato, con la diferencia del backend tal cual", () => {
    expect(columns.map((c) => c.header)).toEqual([
      "Cuenta",
      "Estatus",
      "Periodo desde",
      "Periodo hasta",
      "Estado de cuenta",
      "Libros",
      "Diferencia",
      "Moneda",
    ]);
    const row = conciliacion();
    expect(columns.map((c) => c.text(row))).toEqual([
      "QA CONCILIACION MXN",
      "Borrador",
      "01 mar 2026",
      "31 mar 2026",
      "9300",
      "9419",
      "-119",
      "MXN",
    ]);
  });

  test("sin alias, fechas ni moneda conocida no inventa datos", () => {
    const row = conciliacion({
      cuenta_bancaria: 9,
      cuenta_bancaria_alias: null,
      fecha_inicio: null,
      fecha_final: null,
      diferencia: "0.00",
    });
    expect(columns.map((c) => c.text(row))).toEqual([
      "Cuenta #9",
      "Borrador",
      "",
      "",
      "9300",
      "9419",
      "0",
      "",
    ]);
  });

  test("el CSV lleva una fila por conciliación", () => {
    const csv = buildListCsv(columns, [
      conciliacion(),
      conciliacion({ id: 6, estatus: "Cerrada" }),
    ]);
    expect(csv.split("\n")).toHaveLength(3);
  });
});
