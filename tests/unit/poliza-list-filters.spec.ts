import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { getColumns, POLIZA_HEADER_FILTERS } from "@/src/features/polizas/components/PolizaColumns";
import { POLIZAS_TABLE } from "@/src/features/polizas/constants/polizasTable";
import type { PolizaListRow } from "@/src/features/polizas/interfaces/poliza.interface";
import { getPolizas } from "@/src/features/polizas/services/actions";
import { POLIZA_EXPORT_COLUMNS } from "@/src/features/polizas/utils/polizaExport";
import {
  getPolizaCuadre,
  getPolizaOrigen,
  getResponsableLabel,
  type PolizaOrigenSource,
} from "@/src/features/polizas/utils/polizaLabels";
import { buildListCsv } from "@/src/utils/listExport";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { polizaRow } from "./support/polizaFixture";

/** EC-1006: filtros en la URL, textos, columnas y exportación del listado de pólizas. */

const listRow = (overrides: Partial<PolizaListRow> = {}): PolizaListRow => ({
  ...polizaRow(overrides),
  sucursal_nombre: overrides.sucursal_nombre ?? "MATRIZ",
});

/** Sin nada de lo que el backend puede no mandar, y sin movimientos. */
const sparse = listRow({
  id: 31,
  folio: null,
  fecha: null,
  concepto: null,
  estatus: "Borrador",
  usuario_creacion: null,
  usuario_creacion_nombre: null,
  origen_tipo: null,
  origen_id: null,
  origen_folio: null,
  total_cargos: "0.00",
  total_abonos: "0.00",
  cuadre_correcto: true,
  poliza_detalles: [],
  sucursal_nombre: "Sucursal #7",
});

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(POLIZAS_TABLE, (key) => params.get(key)).filters;
  };

  test("solo lee las fechas, con los nombres del backend", () => {
    expect(read("fecha_inicio=2026-11-01&fecha_fin=2026-11-30")).toEqual({
      fecha_inicio: "2026-11-01",
      fecha_fin: "2026-11-30",
    });
  });

  test("responsable, tercero y estatus en la URL no son filtros de servidor", () => {
    expect(read("usuario_creacion=4&cliente=2&proveedor=3&estatus=Borrador")).toEqual({});
  });

  test("una fecha mal formada se descarta; un rango invertido descarta las dos", () => {
    expect(read("fecha_inicio=20261101&fecha_fin=2026-11-30")).toEqual({ fecha_fin: "2026-11-30" });
    expect(read("fecha_inicio=2026-11-30&fecha_fin=2026-11-01")).toEqual({});
  });

  test("viajan como parámetros de la petición", async () => {
    const originalGet = v1_api.get;
    const calls: unknown[] = [];
    v1_api.get = (async (url: string, config: unknown) => {
      calls.push([url, config]);
      return { data: [] };
    }) as typeof v1_api.get;
    const params = { fecha_inicio: "2026-11-01", fecha_fin: "2026-11-30" };
    try {
      await getPolizas(params);
      await getPolizas();
    } finally {
      v1_api.get = originalGet;
    }
    expect(calls).toEqual([
      ["/finanzas/polizas/", { params }],
      ["/finanzas/polizas/", { params: {} }],
    ]);
  });
});

test.describe("origen", () => {
  const origen = (overrides: Partial<PolizaOrigenSource> = {}) =>
    getPolizaOrigen({
      origen_tipo: "Factura",
      origen_id: 75,
      origen_folio: "F-00012",
      poliza_reversa_de: null,
      ...overrides,
    });

  const tipos = [
    ["Factura", "Factura", "sin folio"],
    ["FacturaProveedor", "Factura de proveedor", "sin folio"],
    ["NotaCredito", "Nota de crédito", "sin folio"],
    ["Cobro", "Cobro", "sin folio"],
    ["Pago", "Pago", "sin referencia"],
    ["MovimientoBancario", "Movimiento bancario", "sin referencia"],
  ] as const;
  for (const [origen_tipo, tipo, missing] of tipos) {
    test(`${origen_tipo}: su folio o, si falta, «${tipo} ${missing}»; solo la factura se enlaza`, () => {
      expect(origen({ origen_tipo, origen_folio: "X-1" })).toEqual({
        tipo,
        label: "X-1",
        fullLabel: `${tipo} X-1`,
        facturaId: origen_tipo === "Factura" ? 75 : null,
      });
      for (const origen_folio of [null, undefined, "", "  "]) {
        const label = `${tipo} ${missing}`;
        expect(origen({ origen_tipo, origen_folio })).toEqual({
          tipo,
          label,
          fullLabel: label,
          facturaId: null,
        });
      }
    });
  }

  test("una factura sin id no se enlaza", () => {
    expect(origen({ origen_id: null })).toMatchObject({ label: "F-00012", facturaId: null });
  });

  test("sin origen dice «Sin origen» (nunca «Manual») o «Contrapóliza» si revierte a otra", () => {
    const none = { origen_tipo: null, origen_id: null, origen_folio: null };
    expect(origen(none)).toEqual({
      tipo: "",
      label: "Sin origen",
      fullLabel: "Sin origen",
      facturaId: null,
    });
    expect(origen({ ...none, poliza_reversa_de: 5 }).label).toBe("Contrapóliza");
    // La que sí tiene origen muestra el de su original, con su enlace.
    expect(origen({ poliza_reversa_de: 5 })).toMatchObject({ label: "F-00012", facturaId: 75 });
  });

  test("un tipo que el front no conoce sale tal cual, sin enlace", () => {
    expect(origen({ origen_tipo: "toString", origen_folio: null })).toEqual({
      tipo: "toString",
      label: "toString sin folio",
      fullLabel: "toString sin folio",
      facturaId: null,
    });
  });
});

test.describe("cuadre y responsable", () => {
  const cuadre = (total_cargos: string, total_abonos: string, cuadre_correcto: boolean) =>
    getPolizaCuadre({ total_cargos, total_abonos, cuadre_correcto });

  test("lo decide el backend, salvo con los dos totales en cero", () => {
    expect(cuadre("100.00", "99.99", true)).toBe("Cuadra");
    expect(cuadre("100.00", "90.00", false)).toBe("No cuadra");
    expect(cuadre("0.00", "0.00", true)).toBe("Sin importes");
    expect(cuadre("0.00", "0.01", true)).toBe("Cuadra");
    expect(cuadre("0.00", "5.00", false)).toBe("No cuadra");
  });

  test("el responsable es su nombre, su id si no llegó, o vacío", () => {
    expect(getResponsableLabel(polizaRow())).toBe("Ana Ruiz");
    expect(getResponsableLabel(polizaRow({ usuario_creacion_nombre: undefined }))).toBe("Usuario #1");
    expect(getResponsableLabel(sparse)).toBe("");
  });
});

test.describe("columnas", () => {
  const rows = [
    sparse,
    listRow(),
    listRow({ id: 32, estatus: "Borrador", cuadre_correcto: false, tipo: "Ajuste" }),
    // Homónima de la responsable de arriba.
    listRow({ id: 33, usuario_creacion: 2, usuario_creacion_nombre: "Ana Ruiz" }),
  ];
  const { column, cellText, options, matching } = harness(
    withHeaderFilters(getColumns() as ColumnDef<PolizaListRow, unknown>[], rows, POLIZA_HEADER_FILTERS),
    rows,
  );
  const idOf = (definition: ColumnDef<PolizaListRow>) =>
    definition.id ?? (definition as { accessorKey?: string }).accessorKey ?? "";
  const labels = (id: string) => options(id).map((option) => option.label);
  const ids = (id: string, value: string) => matching(id, value).map((row) => row.id);

  test("visibles y ocultas, en el orden acordado", () => {
    const list = (hidden: boolean) =>
      getColumns()
        .filter((definition) => Boolean(definition.meta?.hiddenByDefault) === hidden)
        .map(idOf);
    expect(list(false)).toEqual([
      "fecha",
      "folio",
      "tipo",
      "concepto",
      "usuario_creacion_nombre",
      "total_cargos",
      "total_abonos",
    ]);
    expect(list(true)).toEqual(["estatus", "cuadre", "origen", "sucursal_nombre"]);
    expect(column("fecha").meta?.label ?? column("fecha").header).toBe("Fecha / Origen");
    expect(column("folio").meta?.label ?? column("folio").header).toBe("Póliza / Cuadre");
  });

  test("un campo vacío nunca es null: si no, la columna sale de la búsqueda", () => {
    for (const definition of getColumns()) {
      const id = idOf(definition);
      // Nunca llegan vacíos (`accessorKey`).
      if (["estatus", "tipo"].includes(id)) continue;
      expect(typeof cellText(id, sparse), id).toBe("string");
    }
  });

  test("la búsqueda lee origen con su tipo, cuadre, responsable y sucursal", () => {
    expect(cellText("origen", listRow())).toBe("Factura F-00012");
    expect(cellText("origen", sparse)).toBe("Sin origen");
    expect(cellText("cuadre", sparse)).toBe("Sin importes");
    expect(cellText("usuario_creacion_nombre", listRow())).toBe("Ana Ruiz");
    expect(cellText("sucursal_nombre", sparse)).toBe("Sucursal #7");
    expect(cellText("folio", sparse)).toBe("#31");
  });

  test("solo estatus, cuadre, tipo y responsable llevan filtro de encabezado", () => {
    expect(Object.keys(POLIZA_HEADER_FILTERS)).toEqual([
      "fecha",
      "folio",
      "tipo",
      "usuario_creacion_nombre",
    ]);
    expect(labels("fecha")).toEqual(["Todos", "Borrador", "Contabilizada", "Cancelada"]);
    expect(labels("folio")).toEqual(["Todos", "Cuadra", "No cuadra", "Sin importes"]);
    expect(labels("tipo")).toEqual(["Todos", "Diario", "Ingreso", "Egreso", "Ajuste"]);
  });

  test("estatus, cuadre y tipo filtran por su valor; la vacía solo sale en «Sin importes»", () => {
    expect(ids("fecha", "Borrador")).toEqual([31, 32]);
    expect(ids("folio", "Cuadra")).toEqual([899, 33]);
    expect(ids("folio", "No cuadra")).toEqual([32]);
    expect(ids("folio", "Sin importes")).toEqual([31]);
    expect(ids("tipo", "Ajuste")).toEqual([32]);
  });

  test("el responsable filtra por id, sin juntar homónimos, y hay «Sin responsable»", () => {
    const [todos, sin, ...people] = options("usuario_creacion_nombre");
    expect([todos.label, sin.label]).toEqual(["Todos", "Sin responsable"]);
    expect(people).toEqual([
      { value: "1", label: "Ana Ruiz" },
      { value: "2", label: "Ana Ruiz" },
    ]);
    expect(ids("usuario_creacion_nombre", "1")).toEqual([899, 32]);
    expect(ids("usuario_creacion_nombre", "2")).toEqual([33]);
    expect(ids("usuario_creacion_nombre", sin.value ?? "")).toEqual([31]);
  });

  test("si las filas de las opciones fallaron, solo responsable lo dice: las demás salen del catálogo", () => {
    const withError = withHeaderFilters(
      getColumns() as ColumnDef<PolizaListRow, unknown>[],
      rows,
      POLIZA_HEADER_FILTERS,
      { rowsError: true },
    );
    const isError = (id: string) =>
      withError.find((definition) => idOf(definition) === id)?.meta?.headerFilter?.isError;
    expect(isError("usuario_creacion_nombre")).toBe(true);
    expect(["fecha", "folio", "tipo"].map(isError)).toEqual([false, false, false]);
    expect(column("usuario_creacion_nombre").meta?.headerFilter?.isError).toBe(false);
  });
});

test.describe("exportación", () => {
  const exported = (row: PolizaListRow) =>
    POLIZA_EXPORT_COLUMNS.map((column) => [column.header, column.text(row)]);

  test("una columna por dato, en el orden acordado y sin moneda", () => {
    expect(exported(listRow({ concepto: 'Venta "A", mostrador', total_cargos: "1160.50" }))).toEqual([
      ["Fecha", "17 nov 2026"],
      ["Tipo de origen", "Factura"],
      ["Origen", "F-00012"],
      ["Estatus", "Contabilizada"],
      ["Póliza", "POL-000001"],
      ["Cuadre", "Cuadra"],
      ["Tipo", "Diario"],
      ["Concepto", 'Venta "A", mostrador'],
      ["Responsable", "Ana Ruiz"],
      ["Sucursal", "MATRIZ"],
      ["Cargos", "1160.5"],
      ["Abonos", "100"],
    ]);
    expect(buildListCsv(POLIZA_EXPORT_COLUMNS, [listRow({ concepto: "A, B" })])).toContain('"A, B"');
  });

  test("lo que falta sale con su texto o vacío, nunca «null», y el cero es cero", () => {
    expect(exported(sparse)).toEqual([
      ["Fecha", ""],
      ["Tipo de origen", ""],
      ["Origen", "Sin origen"],
      ["Estatus", "Borrador"],
      ["Póliza", "#31"],
      ["Cuadre", "Sin importes"],
      ["Tipo", "Diario"],
      ["Concepto", ""],
      ["Responsable", ""],
      ["Sucursal", "Sucursal #7"],
      ["Cargos", "0"],
      ["Abonos", "0"],
    ]);
  });
});
