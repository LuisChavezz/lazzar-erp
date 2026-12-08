import { expect, test } from "@playwright/test";
import { readServerTableState, toServerTableCriteria } from "@/src/utils/serverTableParams";
import { digitalStockTable } from "@/src/features/digital-stock/constants/digitalStockTable";
import {
  digitalStockRequest,
  digitalStockSucursalId,
  isDigitalStockDefaultView,
  resolveDigitalStockDefaultBranch,
  withDefaultBranchQuery,
} from "@/src/features/digital-stock/utils/digitalStockBranch";

/** EC-1069: sucursal por defecto y filtro de variantes de Stock digital. */

const stateOf = (query: string) => {
  const params = new URLSearchParams(query);
  return readServerTableState(digitalStockTable, (key) => params.get(key));
};
const requestOf = (query: string) =>
  digitalStockRequest(toServerTableCriteria(digitalStockTable, stateOf(query)));

test.describe("sucursal por defecto", () => {
  test("sin sucursal en la URL, preselecciona la del workspace", () => {
    expect(
      resolveDigitalStockDefaultBranch({ sucursal: undefined, branchId: 7, isBranchLoading: false }),
    ).toEqual({ pending: true, applyId: 7 });
  });

  test("sin sucursal válida (null) queda como antes: toda la empresa, sin esperar", () => {
    expect(
      resolveDigitalStockDefaultBranch({ sucursal: undefined, branchId: null, isBranchLoading: false }),
    ).toEqual({ pending: false, applyId: null });
  });

  test("mientras carga la sucursal la lista espera y no aplica nada", () => {
    expect(
      resolveDigitalStockDefaultBranch({ sucursal: undefined, branchId: null, isBranchLoading: true }),
    ).toEqual({ pending: true, applyId: null });
  });

  test("una sucursal en la URL manda, también 'todas'", () => {
    for (const sucursal of [3, "todas"] as const) {
      expect(
        resolveDigitalStockDefaultBranch({ sucursal, branchId: 7, isBranchLoading: false }),
      ).toEqual({ pending: false, applyId: null });
    }
  });

  test("'todas' vive en la URL pero no llega al backend", () => {
    expect(stateOf("sucursal=todas").filters.sucursal).toBe("todas");
    expect(requestOf("sucursal=todas&solo=faltantes")).toEqual({ solo: "faltantes" });
    expect(requestOf("sucursal=5")).toEqual({ sucursal: "5" });
    expect(digitalStockSucursalId("todas")).toBeUndefined();
    expect(digitalStockSucursalId(5)).toBe(5);
  });

  test("una sucursal inválida se trata como ausente (y entonces aplica el default)", () => {
    expect(stateOf("sucursal=abc").filters.sucursal).toBeUndefined();
    expect(stateOf("sucursal=0").filters.sucursal).toBeUndefined();
  });

  test("la preselección sola no ofrece 'Limpiar filtros'; cualquier otro cambio sí", () => {
    const view = (query: string, defaultId: number | null) => {
      const state = stateOf(query);
      return isDigitalStockDefaultView(state.filters, state.search, defaultId);
    };
    expect(view("sucursal=7", 7)).toBe(true);
    expect(view("", null)).toBe(true);
    expect(view("sucursal=todas", 7)).toBe(false);
    expect(view("sucursal=3", 7)).toBe(false);
    expect(view("sucursal=7&solo=faltantes", 7)).toBe(false);
    expect(view("sucursal=7&q=playera", 7)).toBe(false);
    expect(view("sucursal=7&variantes=1,2", 7)).toBe(false);
    expect(view("sucursal=3", null)).toBe(false);
  });
});

test.describe("filtro de variantes en la URL", () => {
  test("se normaliza (sin repetidos y en orden) y viaja tal cual al backend", () => {
    expect(stateOf("variantes=3,1,3,2").filters.variantes).toEqual([1, 2, 3]);
    expect(requestOf("variantes=3,1,2&sucursal=4")).toEqual({ variantes: "1,2,3", sucursal: "4" });
  });

  test("un id inválido, una lista vacía o más de 200 invalidan el valor entero", () => {
    expect(stateOf("variantes=1,abc").filters.variantes).toBeUndefined();
    expect(stateOf("variantes=1,,2").filters.variantes).toBeUndefined();
    expect(stateOf("variantes=0").filters.variantes).toBeUndefined();
    expect(stateOf("variantes=").filters.variantes).toBeUndefined();
    const ids = Array.from({ length: 201 }, (_, i) => i + 1).join(",");
    expect(stateOf(`variantes=${ids}`).filters.variantes).toBeUndefined();
    const max = Array.from({ length: 200 }, (_, i) => i + 1).join(",");
    expect(stateOf(`variantes=${max}`).filters.variantes).toHaveLength(200);
  });
});

test.describe("revisión de EC-1069", () => {
  test("escribir la sucursal por defecto conserva la página y lo demás de la URL", () => {
    expect(withDefaultBranchQuery("?page=4&solo=faltantes&from=x", 7)).toBe(
      "page=4&solo=faltantes&from=x&sucursal=7",
    );
    expect(withDefaultBranchQuery("", 7)).toBe("sucursal=7");
    const state = stateOf(withDefaultBranchQuery("?page=4&page_size=100", 7));
    expect(state.page).toBe(4);
    expect(state.pageSize).toBe(100);
    expect(state.filters.sucursal).toBe(7);
  });

  test("el cuerpo de la tabla usa la misma vista por defecto: la página no cuenta como filtro", () => {
    // `useDigitalStockTable` pasa `hasActiveCriteria: !isDefaultView` al cuerpo.
    const view = (query: string, defaultId: number | null) => {
      const state = stateOf(query);
      return isDigitalStockDefaultView(state.filters, state.search, defaultId);
    };
    expect(view("sucursal=7&page=3", 7)).toBe(true);
    expect(view("sucursal=7&solo=faltantes", 7)).toBe(false);
  });
});
