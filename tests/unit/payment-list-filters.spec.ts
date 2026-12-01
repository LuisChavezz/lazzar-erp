import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { v1_api } from "@/src/api/v1.api";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { getColumns, PAYMENT_HEADER_FILTERS } from "@/src/features/payments/components/PaymentColumns";
import { PAYMENTS_TABLE } from "@/src/features/payments/constants/paymentsTable";
import type { Pago } from "@/src/features/payments/interfaces/payment.interface";
import { getPagos } from "@/src/features/payments/services/actions";
import { PAYMENT_EXPORT_COLUMNS } from "@/src/features/payments/utils/pagoExport";
import { getPagoFacturaLabels } from "@/src/features/payments/utils/pagoLabels";
import { buildListCsv } from "@/src/utils/listExport";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { harness } from "./support/headerFilterHarness";
import { pagoLinea as linea, pagoRow as pago } from "./support/pagoFixture";
import { toReactElement } from "./support/pwJsx";

/** EC-1004: filtros en la URL, columnas, factura "+N" y exportación del listado de pagos. */

/** Un pago sin líneas y con vacío en todo lo que el backend puede no mandar. */
const sparse = pago({
  id: 29,
  proveedor_nombre: null,
  cuenta_bancaria_alias: null,
  sucursal: null,
  sucursal_nombre: null,
  sucursal_codigo: null,
  referencia: null,
  referencia_operacion: null,
  pago_detalles: [],
  moneda: undefined,
  moneda_nombre: undefined,
});

test.describe("filtros en la URL", () => {
  const read = (query: string) => {
    const params = new URLSearchParams(query);
    return readServerTableState(PAYMENTS_TABLE, (key) => params.get(key)).filters;
  };

  test("lee los tres con los nombres del backend", () => {
    expect(read("fecha_inicio=2026-11-01&fecha_fin=2026-11-30&proveedor=8")).toEqual({
      fecha_inicio: "2026-11-01",
      fecha_fin: "2026-11-30",
      proveedor: 8,
    });
  });

  test("un proveedor que daría 500 se descarta y no afecta a las fechas", () => {
    for (const value of ["abc", "1.5", "-1", "0", "%20", "99999999999999999999"]) {
      expect(read(`proveedor=${value}&fecha_inicio=2026-11-01`), value).toEqual({
        fecha_inicio: "2026-11-01",
      });
    }
  });

  test("una fecha mal formada se descarta; un rango invertido descarta las dos", () => {
    expect(read("fecha_inicio=20261101&fecha_fin=2026-11-30")).toEqual({ fecha_fin: "2026-11-30" });
    expect(read("fecha_inicio=2026-11-30&fecha_fin=2026-11-01&proveedor=8")).toEqual({ proveedor: 8 });
  });

  test("viajan como parámetros de la petición", async () => {
    const originalGet = v1_api.get;
    const calls: unknown[] = [];
    v1_api.get = (async (url: string, config: unknown) => {
      calls.push([url, config]);
      return { data: [] };
    }) as typeof v1_api.get;
    const params = { fecha_inicio: "2026-11-01", fecha_fin: "2026-11-30", proveedor: 8 };
    try {
      await getPagos(params);
    } finally {
      v1_api.get = originalGet;
    }
    expect(calls).toEqual([["/finanzas/pagos/", { params }]]);
  });
});

test.describe("facturas del pago", () => {
  const labels = (pago_detalles: Pago["pago_detalles"]) => getPagoFacturaLabels({ pago_detalles });

  test("la primera es la de la línea con menor id, llegue en el orden que llegue", () => {
    const lineas = [
      linea({ id: 30, cxp: 3, factura_proveedor_folio: "C" }),
      linea({ id: 10, cxp: 1, factura_proveedor_folio: "A" }),
      linea({ id: 20, cxp: 2, factura_proveedor_folio: "B" }),
    ];
    expect(labels(lineas)).toEqual(["A", "B", "C"]);
    // No reordena el arreglo de la caché.
    expect(lineas.map((item) => item.id)).toEqual([30, 10, 20]);
  });

  test("cuenta CxP distintas: ni una CxP repetida suma, ni dos folios iguales se juntan", () => {
    expect(
      labels([linea({ id: 1, cxp: 1 }), linea({ id: 2, cxp: 1 }), linea({ id: 3, cxp: 2 })]),
    ).toEqual(["A-123", "A-123"]);
  });

  test("sin folio (null, vacío, espacios o ausente) va `CxP #N`", () => {
    for (const folio of [null, "", "  ", undefined]) {
      expect(labels([linea({ cxp: 44, factura_proveedor_folio: folio })])).toEqual(["CxP #44"]);
    }
  });

  test("un pago sin líneas no tiene facturas", () => {
    expect(labels([])).toEqual([]);
  });
});

test.describe("columnas", () => {
  const rows = [sparse, pago()];
  const { column, cellText } = harness(
    withHeaderFilters(getColumns() as ColumnDef<Pago, unknown>[], rows, PAYMENT_HEADER_FILTERS),
    rows,
  );
  const idOf = (definition: ColumnDef<Pago>) =>
    definition.id ?? (definition as { accessorKey?: string }).accessorKey ?? "";
  const render = (id: string, row: Pago) => {
    const cell = column(id).cell as (context: unknown) => ReactNode;
    return renderToStaticMarkup(
      toReactElement(
        cell({ row: { original: row }, getValue: () => cellText(id, row) }) as never,
      ),
    );
  };

  test("visibles y ocultas, en el orden acordado", () => {
    const ids = (hidden: boolean) =>
      getColumns()
        .filter((c) => Boolean(c.meta?.hiddenByDefault) === hidden)
        .map(idOf);
    expect(ids(false)).toEqual([
      "fecha_pago",
      "id",
      "proveedor_nombre",
      "sucursal_nombre",
      "cuenta_bancaria_alias",
      "metodo_pago",
      "total_pagado",
    ]);
    expect(ids(true)).toEqual([
      "estatus",
      "facturas",
      "referencia",
      "referencia_operacion",
      "moneda_nombre",
    ]);
  });

  test("un campo vacío nunca es null: si no, la columna sale de la búsqueda", () => {
    for (const definition of getColumns()) {
      const id = idOf(definition);
      // Nunca llegan vacíos (`accessorKey`).
      if (["fecha_pago", "estatus", "metodo_pago"].includes(id)) continue;
      expect(typeof cellText(id, sparse), id).toBe("string");
    }
    expect(cellText("id", sparse)).toBe("#29");
    expect(cellText("proveedor_nombre", sparse)).toBe("Proveedor #9");
    expect(cellText("facturas", sparse)).toBe("");
  });

  test("la búsqueda encuentra todas las facturas, no solo la visible", () => {
    const varias = pago({
      pago_detalles: [linea({ id: 2, cxp: 2, factura_proveedor_folio: "B-9" }), linea({ id: 1, cxp: 1 })],
    });
    expect(cellText("facturas", varias)).toBe("A-123, B-9");
  });

  test("el `#id` se ordena como número", () => {
    const sort = column("id").sortingFn as (a: unknown, b: unknown) => number;
    expect(sort({ original: pago({ id: 9 }) }, { original: pago({ id: 100 }) })).toBeLessThan(0);
  });

  test("primera columna: fecha, factura en texto con «+N» y estatus", () => {
    const html = render(
      "fecha_pago",
      pago({
        pago_detalles: [
          linea({ id: 3, cxp: 3, factura_proveedor_folio: null }),
          linea({ id: 1, cxp: 1 }),
          linea({ id: 2, cxp: 2, factura_proveedor_folio: "B-9" }),
        ],
      }),
    );
    expect(html).toContain("12 nov 2026");
    expect(html).toContain(">A-123<");
    expect(html).toContain('title="B-9, CxP #3"');
    expect(html).toContain("+2");
    expect(html).toContain("Aplicado");
    expect(html).not.toContain("href=");
    expect(html).not.toContain("<button");
  });

  test("una sola factura no lleva «+N», y sin líneas dice «Sin factura»", () => {
    expect(render("fecha_pago", pago())).not.toContain("+");
    expect(render("fecha_pago", sparse)).toContain("Sin factura");
  });

  test("el total va en la moneda de la fila y, sin moneda, sin símbolo", () => {
    expect(render("total_pagado", pago())).toMatch(/>USD\s580\.00</);
    expect(render("total_pagado", pago({ moneda_nombre: "MXN" }))).toContain(">$580.00<");
    expect(render("total_pagado", sparse)).toContain(">580.00<");
    expect(render("total_pagado", pago({ moneda_nombre: null }))).toContain(">580.00<");
  });
});

test.describe("exportación", () => {
  const exported = (row: Pago) =>
    Object.fromEntries(PAYMENT_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)]));

  test("una columna por dato, en el orden acordado y con todas las facturas", () => {
    const row = pago({
      pago_detalles: [linea({ id: 2, cxp: 2, factura_proveedor_folio: null }), linea({ id: 1, cxp: 1 })],
    });
    expect(PAYMENT_EXPORT_COLUMNS.map((c) => [c.header, c.text(row)])).toEqual([
      ["Fecha", "12 nov 2026"],
      ["Facturas", "A-123, CxP #2"],
      ["Estatus", "Aplicado"],
      ["Pago", "#12"],
      ["Proveedor", "TEXTILES DEL BAJIO"],
      ["Sucursal", "MATRIZ"],
      ["Cuenta", "BBVA USD"],
      ["Método", "Transferencia"],
      ["Referencia", "REF-1"],
      ["Referencia de operación", "OP-9"],
      ["Total", "580"],
      ["Moneda", "USD"],
    ]);
    // Los folios van en UNA celda del CSV, aunque lleven coma.
    expect(buildListCsv(PAYMENT_EXPORT_COLUMNS, [row])).toContain('"A-123, CxP #2"');
  });

  test("lo que falta sale vacío o con su id, nunca «null»", () => {
    expect(exported(sparse)).toEqual({
      Fecha: "12 nov 2026",
      Facturas: "",
      Estatus: "Aplicado",
      Pago: "#29",
      Proveedor: "Proveedor #9",
      Sucursal: "",
      Cuenta: "",
      Método: "Transferencia",
      Referencia: "",
      "Referencia de operación": "",
      Total: "580",
      Moneda: "",
    });
  });
});
