import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { SessionProvider } from "next-auth/react";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import {
  getCollectionColumns,
  getCollectionHeaderFilters,
} from "@/src/features/collections/components/CollectionColumns";
import { COLLECTIONS_TABLE } from "@/src/features/collections/constants/collectionsTable";
import type { Cobro } from "@/src/features/collections/interfaces/collection.interface";
import { getCobros } from "@/src/features/collections/services/actions";
import { COLLECTION_EXPORT_COLUMNS } from "@/src/features/collections/utils/cobroExport";
import { buildListCsv } from "@/src/utils/listExport";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { cobroLinea as linea, cobroRow as cobro } from "./support/cobroFixture";
import { toReactElement } from "./support/pwJsx";

/** EC-1005: filtros en la URL, columnas, factura "+N" y exportación del listado de cobros. */

/**
 * Un borrador sin líneas y con vacío en todo lo que el backend puede no mandar.
 * Sin líneas el backend manda `facturas_ppd: false`, y su REP sigue siendo
 * "Sin REP" (EC-1108).
 */
const sparse = cobro({
  id: 29,
  folio: null,
  estatus: "Borrador",
  cliente_nombre: "",
  cuenta_bancaria_alias: null,
  cuenta_bancaria_moneda_codigo: null,
  sucursal: null,
  sucursal_nombre: null,
  sucursal_codigo: null,
  referencia_operacion: null,
  facturas_ppd: false,
  cobro_detalles: [],
});

/** Con alguna factura que no es PPD (EC-1108): su REP no aplica. */
const pue = cobro({ id: 31, facturas_ppd: false });

/** Desordenadas, con una CxC repetida y otra sin folio: A, B y `CxC #3`. */
const varias = cobro({
  cobro_detalles: [
    linea({ id: 4, cxc: 3, factura_id: 103, factura_folio: null }),
    linea({ id: 1, cxc: 1, factura_id: 101, factura_folio: "F-A" }),
    linea({ id: 3, cxc: 1, factura_id: 101, factura_folio: "F-A" }),
    linea({ id: 2, cxc: 2, factura_id: 102, factura_folio: "F-B" }),
  ],
});

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(COLLECTIONS_TABLE, (key) => params.get(key)).filters;
  };

  test("lee los tres con los nombres del backend, y nada más", () => {
    expect(
      read(
        "fecha_inicio=2026-11-01&fecha_fin=2026-11-30&cliente=8&sucursal=1&moneda=1&factura=2&cxc=3&vendedor=4&search=x",
      ),
    ).toEqual({ fecha_inicio: "2026-11-01", fecha_fin: "2026-11-30", cliente: 8 });
  });

  test("un cliente inválido se descarta y no afecta a las fechas", () => {
    for (const value of ["abc", "1.5", "-1", "0", "%20", "99999999999999999999"]) {
      expect(read(`cliente=${value}&fecha_inicio=2026-11-01`), value).toEqual({
        fecha_inicio: "2026-11-01",
      });
    }
  });

  test("una fecha mal formada se descarta; un rango invertido descarta las dos", () => {
    expect(read("fecha_inicio=20261101&fecha_fin=2026-11-30")).toEqual({ fecha_fin: "2026-11-30" });
    expect(read("fecha_inicio=2026-11-30&fecha_fin=2026-11-01&cliente=8")).toEqual({ cliente: 8 });
  });

  test("viajan como parámetros de la petición", async () => {
    const originalGet = v1_api.get;
    const calls: unknown[] = [];
    v1_api.get = (async (url: string, config: unknown) => {
      calls.push([url, config]);
      return { data: [] };
    }) as typeof v1_api.get;
    const params = { fecha_inicio: "2026-11-01", fecha_fin: "2026-11-30", cliente: 8 };
    try {
      await getCobros(params);
      await getCobros();
    } finally {
      v1_api.get = originalGet;
    }
    expect(calls).toEqual([
      ["/finanzas/cobros/", { params }],
      ["/finanzas/cobros/", { params: {} }],
    ]);
  });
});

test.describe("columnas", () => {
  const rows = [
    sparse,
    cobro({ rep_uuid: "UUID" }),
    cobro({ id: 30, rep_cancelado_uuid: "VIEJO" }),
    pue,
  ];
  const { column, options, matching, cellText } = harness(
    withHeaderFilters(
      getCollectionColumns() as ColumnDef<Cobro, unknown>[],
      rows,
      getCollectionHeaderFilters(),
    ),
    rows,
  );
  const idOf = (definition: ColumnDef<Cobro>) =>
    definition.id ?? (definition as { accessorKey?: string }).accessorKey ?? "";
  const render = (id: string, row: Cobro, permissions: string[] = ["R-CONTABILIDAD"]) => {
    const cell = column(id).cell as (context: unknown) => ReactNode;
    const session = { expires: "2099-01-01T00:00:00.000Z", user: { role: "user", permissions } };
    return renderToStaticMarkup(
      createElement(
        SessionProvider,
        { session } as unknown as Parameters<typeof SessionProvider>[0],
        toReactElement(
          cell({ row: { original: row }, getValue: () => cellText(id, row) }) as never,
        ),
      ),
    );
  };

  test("visibles y ocultas, en el orden acordado", () => {
    const ids = (hidden: boolean) =>
      getCollectionColumns()
        .filter((c) => Boolean(c.meta?.hiddenByDefault) === hidden)
        .map(idOf);
    expect(ids(false)).toEqual([
      "fecha_cobro",
      "id",
      "cliente_nombre",
      "sucursal_nombre",
      "cuenta_bancaria_alias",
      "metodo_pago",
      "total_cobrado",
    ]);
    expect(ids(true)).toEqual([
      "estatus",
      "rep",
      "facturas",
      "referencia",
      "referencia_operacion",
      "moneda_codigo",
    ]);
  });

  test("la fecha filtra por estatus y el cobro por REP; el cliente ya no está aquí", () => {
    expect(options("fecha_cobro").map((option) => option.label)).toEqual([
      "Todos",
      "Borrador",
      "Aplicado",
      "Cancelado",
    ]);
    expect(options("id").map((option) => option.label).sort()).toEqual(
      [
        "Todos",
        "Timbrado",
        "Timbrado pendiente",
        "Cancelación solicitada",
        "Cancelado ante el SAT",
        "No aplica",
        "Sin REP",
      ].sort(),
    );
    expect(matching("fecha_cobro", "Borrador").map((row) => row.id)).toEqual([29]);
    expect(matching("id", "cancelado_sat").map((row) => row.id)).toEqual([30]);
    expect(matching("id", "sin_rep").map((row) => row.id)).toEqual([29]);
    expect(matching("id", "no_aplica").map((row) => row.id)).toEqual([31]);
    expect(column("cliente_nombre").meta?.headerFilter).toBeUndefined();
    for (const id of ["sucursal_nombre", "cuenta_bancaria_alias", "metodo_pago"]) {
      expect(column(id).meta?.headerFilter, id).toBeDefined();
    }
  });

  test("un campo vacío nunca es null: si no, la columna sale de la búsqueda", () => {
    for (const definition of getCollectionColumns()) {
      const id = idOf(definition);
      // Nunca llegan vacíos (`accessorKey`).
      if (["fecha_cobro", "estatus", "metodo_pago"].includes(id)) continue;
      expect(typeof cellText(id, sparse), id).toBe("string");
    }
    expect(cellText("cliente_nombre", sparse)).toBe("Cliente #43");
    expect(cellText("facturas", sparse)).toBe("");
  });

  test("la búsqueda encuentra el folio, el `#id`, el REP y todas las facturas", () => {
    expect(cellText("id", sparse)).toBe("#29");
    expect(cellText("id", varias)).toBe("COB-00001 #18");
    expect(cellText("rep", sparse)).toBe("Sin REP");
    expect(cellText("rep", pue)).toBe("No aplica");
    expect(cellText("referencia", varias)).toBe("Autorización TPV");
    expect(cellText("facturas", varias)).toBe("F-A, F-B, CxC #3");
  });

  test("el cobro se ordena por id, y el primer clic pone los más recientes arriba", () => {
    const sort = column("id").sortingFn as (a: unknown, b: unknown) => number;
    expect(sort({ original: cobro({ id: 9 }) }, { original: cobro({ id: 100 }) })).toBeLessThan(0);
    expect(column("id").sortDescFirst).toBe(true);
  });

  test("primera columna: fecha, factura con enlace y origen, «+N» y estatus", () => {
    const html = render("fecha_cobro", varias);
    expect(html).toContain("22 oct 2026");
    expect(html).toContain('href="/finance/invoicing/101?from=collections"');
    // La celda puede cortar el folio: el enlace lo trae completo.
    expect(html).toContain('title="Ver detalle de la factura F-A"');
    expect(html).toContain(">F-A<");
    expect(html).toContain('title="F-B, CxC #3"');
    expect(html).toContain("+2");
    expect(html).toContain("Aplicado");
  });

  test("sin acceso a Facturación (solo CxC), la factura es texto", () => {
    const html = render("fecha_cobro", varias, ["R-CONTABILIDAD-CXC"]);
    expect(html).toContain(">F-A<");
    expect(html).toContain('title="F-A"');
    expect(html).toContain("+2");
    expect(html).not.toContain("href=");
  });

  test("sin folio es `CxC #N` en texto; sin líneas, «Sin factura»; una sola no lleva «+N»", () => {
    const sinFolio = render("fecha_cobro", cobro({ cobro_detalles: [linea({ factura_folio: null })] }));
    expect(sinFolio).toContain("CxC #28");
    expect(sinFolio).not.toContain("href=");
    expect(sinFolio).not.toContain("+");
    expect(render("fecha_cobro", sparse)).toContain("Sin factura");
  });

  test("el total va en la moneda de la cuenta y, sin moneda, sin símbolo", () => {
    expect(render("total_cobrado", cobro())).toMatch(/>USD\s50\.00</);
    expect(render("total_cobrado", cobro({ cuenta_bancaria_moneda_codigo: "MXN" }))).toContain(">$50.00<");
    expect(render("total_cobrado", sparse)).toContain(">50.00<");
  });
});

test.describe("exportación", () => {
  const exported = (row: Cobro) =>
    COLLECTION_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)]);

  test("una columna por dato, en el orden acordado y con todas las facturas", () => {
    expect(exported(varias)).toEqual([
      ["Fecha", "22 oct 2026"],
      ["Facturas", "F-A, F-B, CxC #3"],
      ["Estatus", "Aplicado"],
      ["Cobro", "COB-00001"],
      ["REP", "Sin REP"],
      ["Cliente", "TEXTILES DEL BAJIO"],
      ["Sucursal", "MATRIZ"],
      ["Cuenta", "BANORTE USD"],
      ["Método", "Transferencia"],
      ["Referencia", "Autorización TPV"],
      ["Referencia de operación", "OP-9"],
      ["Total", "50"],
      ["Moneda", "USD"],
    ]);
    expect(COLLECTION_EXPORT_COLUMNS.find((c) => c.header === "REP")?.text(pue)).toBe("No aplica");
    // Los folios van en UNA celda del CSV, aunque lleven coma.
    expect(buildListCsv(COLLECTION_EXPORT_COLUMNS, [varias])).toContain('"F-A, F-B, CxC #3"');
  });

  test("lo que falta sale vacío o con su id, nunca «null»", () => {
    expect(Object.fromEntries(exported(sparse))).toMatchObject({
      Facturas: "",
      Estatus: "Borrador",
      Cobro: "#29",
      Cliente: "Cliente #43",
      Sucursal: "",
      Cuenta: "",
      "Referencia de operación": "",
      Moneda: "",
    });
  });
});
