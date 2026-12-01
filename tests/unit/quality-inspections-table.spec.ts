import { expect, test } from "@playwright/test";
import {
  getQualityDoneColumns,
  toQualityDoneRow,
} from "@/src/features/quality-inspections/components/QualityInspectionColumns";
import {
  parseQualityTab,
  qualityInspectionsTable,
} from "@/src/features/quality-inspections/constants/qualityInspectionsTable";
import type { QualityInspection } from "@/src/features/quality-inspections/interfaces/quality-inspection.interface";
import {
  fetchAllQualityInspections,
  qualityFiltrosParams,
} from "@/src/features/quality-inspections/utils/qualityInspectionsCriteria";
import { qualityListHref, readQualityListParam } from "@/src/features/quality-inspections/utils/qualityListQuery";
import { resolveBack } from "@/src/features/orders/components/PedidoDetailContent";
import { pedidoProveedorApiParams } from "@/src/features/receipts/utils/receiptsApiParams";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";

/** EC-995: contrato de "Inspeccionadas" en modo servidor con nucleo-erp#1559 (EC-1018). */

const adapter = limitOffsetAdapter<QualityInspection>();

/** La petición de la lista con esa URL. */
const apiParams = (qs: string) => {
  const query = new URLSearchParams(qs);
  const state = readServerTableState(qualityInspectionsTable, (key) => query.get(key));
  return pedidoProveedorApiParams(serverTableRequest(qualityInspectionsTable, state, adapter));
};

const PAGE = { limit: 20, offset: 0 };
const ORDERING = "-fecha,-id";

test("sin ?tab= o con uno inválido abre Por inspeccionar", () => {
  for (const value of [null, "", "xyz", "Inspeccionadas", "constructor"]) {
    expect(parseQualityTab(value)).toBe("pendientes");
  }
  expect(parseQualityTab("inspeccionadas")).toBe("inspeccionadas");
});

test.describe("petición de la lista", () => {
  test("los filtros, la búsqueda y la página van con los nombres del endpoint", () => {
    expect(
      apiParams(
        "tab=inspeccionadas&fecha_desde=2026-11-01&fecha_hasta=2026-11-30&pedido=13&tipo_origen=OP&proveedor=4" +
          "&estado=aprobada_condicion&con_rechazos=true&inspector=5&search=%22Ana+Ruiz%22&ordering=origen_folio&page=2",
      ),
    ).toEqual({
      fecha_desde: "2026-11-01",
      fecha_hasta: "2026-11-30",
      pedido: "13",
      tipo_origen: "OP",
      proveedor: "4",
      estado: "aprobada_condicion",
      con_rechazos: "true",
      inspector: "5",
      search: '"Ana Ruiz"',
      ordering: "origen_folio,-id",
      limit: 20,
      offset: 20,
    });
    expect(apiParams("")).toEqual({ ordering: ORDERING, ...PAGE });
  });

  test("Sin pedido e Interno se traducen a con_pedido y con_proveedor", () => {
    expect(apiParams("pedido=sin_pedido&proveedor=sin_proveedor")).toEqual({
      con_pedido: "false",
      con_proveedor: "false",
      ordering: ORDERING,
      ...PAGE,
    });
  });

  test("lo inválido no se envía", () => {
    expect(
      apiParams(
        "pedido=0&proveedor=Ana&tipo_origen=XX&estado=Aprobada&con_rechazos=1&inspector=-1&fecha_desde=2026-13-01" +
          "&con_pedido=false&con_proveedor=false&ordering=recepcion__folio&devolucion_pendiente=true",
      ),
    ).toEqual({ ordering: ORDERING, ...PAGE });
    // Un rango invertido no se envía: el backend respondería 400.
    expect(apiParams("fecha_desde=2026-12-01&fecha_hasta=2026-11-01")).toEqual({ ordering: ORDERING, ...PAGE });
  });
});

test("cada columna usa un orden y un filtro de la tabla, y no queda ninguno sin columna", () => {
  const metas = getQualityDoneColumns({ onOpen: () => undefined }).map((column) => column.meta);
  expect(metas.flatMap((meta) => meta?.serverSort ?? []).sort()).toEqual(
    [...qualityInspectionsTable.ordering!.fields].sort(),
  );
  // El rango de fechas escribe sus dos filtros sin `meta.serverFilter`.
  expect([...metas.flatMap((meta) => meta?.serverFilter ?? []), "fecha_desde", "fecha_hasta"].sort()).toEqual(
    Object.keys(qualityInspectionsTable.filters).sort(),
  );
});

test("filtros/ lleva los filtros y la búsqueda, sin el orden ni la página", () => {
  const params = (qs: string) => qualityFiltrosParams(new URLSearchParams(qs));
  expect(params("tab=inspeccionadas&page=3&page_size=50&ordering=-estado")).toEqual({});
  expect(params("estado=anulada&pedido=sin_pedido&search=RC&ordering=-estado&page=2&proveedor=x")).toEqual({
    estado: "anulada",
    con_pedido: "false",
    search: "RC",
  });
});

test.describe("exportación", () => {
  const exportWith = async (qs: string, total: number) => {
    const requests: Record<string, string | number>[] = [];
    const rows = await fetchAllQualityInspections(
      new URLSearchParams(qs),
      async (params) => {
        requests.push(params);
        const { limit, offset } = params as { limit: number; offset: number };
        const ids = Array.from({ length: total }, (_, i) => i).slice(offset, offset + limit);
        return {
          count: total,
          next: offset + limit < total ? "siguiente" : null,
          previous: null,
          results: ids.map((id) => ({ id }) as QualityInspection),
        };
      },
      adapter,
    );
    return { requests, ids: rows.map((row) => row.id) };
  };

  test("recorre las páginas con los criterios de la URL y sin la página visible", async () => {
    const { requests, ids } = await exportWith("estado=anulada&search=RC&page=4&page_size=10", 700);
    expect(requests).toEqual([
      { estado: "anulada", search: "RC", ordering: ORDERING, limit: 500, offset: 0 },
      { estado: "anulada", search: "RC", ordering: ORDERING, limit: 500, offset: 500 },
    ]);
    expect(ids).toEqual(Array.from({ length: 700 }, (_, i) => i));
  });

  test("con el orden por pedido, en cualquier dirección, usa páginas de 200", async () => {
    for (const ordering of ["pedido_folio", "-pedido_folio"]) {
      const { requests, ids } = await exportWith(`ordering=${ordering}`, 450);
      expect(requests.map(({ limit, offset }) => [limit, offset])).toEqual([[200, 0], [200, 200], [200, 400]]);
      expect(requests.every((params) => params.ordering === `${ordering},-id`)).toBe(true);
      expect(ids).toHaveLength(450);
    }
  });
});

test.describe('"Volver a Calidad" (`?lista=`)', () => {
  const back = (lista: string | string[] | undefined, canOpen = true) =>
    resolveBack("quality", { lista }, () => canOpen).href;

  test("conserva la pestaña, los filtros, la búsqueda, el orden y la página", () => {
    const view =
      "tab=inspeccionadas&fecha_desde=2026-11-01&fecha_hasta=2026-11-30&pedido=sin_pedido&proveedor=4&estado=anulada" +
      "&con_rechazos=false&inspector=5&search=a%26tab%3Dx%23y&ordering=-pedido_folio&page=2&page_size=50";
    const read = readQualityListParam(view);
    expect(Object.fromEntries(new URLSearchParams(read))).toEqual(
      Object.fromEntries(new URLSearchParams(view)),
    );
    // Validar lo ya validado no cambia nada: es lo que hace el pedido al volver.
    expect(readQualityListParam(read)).toBe(read);
    expect(back(read)).toBe(qualityListHref(read));
    expect(back([read, "estado=aprobada"])).toBe(qualityListHref(read));
  });

  test("lo inválido, lo ajeno o la falta del parámetro quedan en /wms/quality-inspections", () => {
    const invalid = [
      undefined,
      "",
      [],
      "tab=pendientes&page=1&ordering=-fecha",
      "tab=otra&estado=Anulada&inspector=-1&page=-1&ordering=id&con_pedido=false",
      "https://evil.test/?x=1",
      "//evil.test",
      "fecha_desde=2026-12-01&fecha_hasta=2026-11-01",
    ];
    for (const lista of invalid) expect(back(lista)).toBe("/wms/quality-inspections");
    expect(back("tab=inspeccionadas&redirect=//evil.test")).toBe("/wms/quality-inspections?tab=inspeccionadas");
  });

  test("sin acceso a Calidad vuelve al inicio", () => {
    expect(back("tab=inspeccionadas", false)).toBe("/");
  });
});

test("la fila toma el origen y el proveedor de la inspección; una anulada tiene 0 aprobadas", () => {
  const inspection = {
    id: 7,
    recepcion_folio: "RC-1",
    tipo_origen: "OP",
    origen_folio: "SM-00005",
    proveedor_nombre: null,
    inspector_nombre: "Ana Ruiz",
    fecha: "2026-11-30",
    estado: "aprobada",
    pedidos: [{ id: 9, folio: "P-9" }],
    detalles: [
      { cantidad_aprobada: "2.50", cantidad_rechazada: "1.00" },
      { cantidad_aprobada: "3.00", cantidad_rechazada: "0.00" },
    ],
  } as QualityInspection;
  expect(toQualityDoneRow(inspection)).toMatchObject({
    tipo_origen: "OP",
    origen: "SM-00005",
    proveedor_nombre: "",
    pedidos: [{ id: 9, folio: "P-9" }],
    aprobadas: 5.5,
    rechazadas: 1,
  });
  expect(toQualityDoneRow({ ...inspection, estado: "anulada" })).toMatchObject({ aprobadas: 0, rechazadas: 1 });
});
