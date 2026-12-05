import { expect, test } from "@playwright/test";
import { getSelectorOverflowMessage } from "@/src/components/SelectorOverflowNotice";
import {
  buildActiveEmployeeOptions,
  getEmployeeOptionLabel,
} from "@/src/features/employees/utils/employeeSelectOptions";
import { buildActivePositionOptions } from "@/src/features/positions/utils/positionSelectOptions";
import { fetchAllSelectorPages, getSelectorOverflow } from "@/src/utils/fetchAllSelectorPages";
import { mergeSelectorOptionsState } from "@/src/utils/selectorOptionsState";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";

/**
 * Pruebas unitarias de EC-1037: las opciones de los `<select>` de RH armadas
 * con los selectores ligeros (activos + el guardado aunque esté inactivo), el
 * aviso de tope de una página precargada y la descarga de todas las páginas
 * del pase de lista. Funciones puras; no se renderiza nada.
 */

const employee = (id: number, nombre_completo: string, activo = true) => ({ id, nombre_completo, activo });

test.describe("buildActiveEmployeeOptions", () => {
  const active = [employee(1, "ANA PÉREZ"), employee(2, "LUIS GÓMEZ")];

  test("alta: solo los activos, en el orden del selector", () => {
    expect(buildActiveEmployeeOptions(active, null, new Map())).toEqual([
      { id: 1, label: "ANA PÉREZ" },
      { id: 2, label: "LUIS GÓMEZ" },
    ]);
  });

  test("edición: el guardado inactivo se conserva primero, con \" (inactivo)\"", () => {
    const saved = new Map([[9, employee(9, "EVA RUIZ", false)]]);
    expect(buildActiveEmployeeOptions(active, 9, saved)).toEqual([
      { id: 9, label: "EVA RUIZ (inactivo)" },
      { id: 1, label: "ANA PÉREZ" },
      { id: 2, label: "LUIS GÓMEZ" },
    ]);
  });

  test("el guardado activo fuera de la página cargada se agrega sin marca", () => {
    const saved = new Map([[700, employee(700, "MARTA DÍAZ")]]);
    expect(buildActiveEmployeeOptions(active, 700, saved)[0]).toEqual({ id: 700, label: "MARTA DÍAZ" });
  });

  test("el guardado que el backend no devolvió se pinta con su id", () => {
    expect(buildActiveEmployeeOptions(active, 99, new Map())[0]).toEqual({ id: 99, label: "Empleado #99" });
  });

  test("el guardado que ya está entre los activos no se duplica", () => {
    expect(buildActiveEmployeeOptions(active, 2, new Map()).map((o) => o.id)).toEqual([1, 2]);
  });

  test("un inactivo que se coló en la página no se ofrece", () => {
    expect(buildActiveEmployeeOptions([...active, employee(3, "BAJA", false)], null, new Map())).toHaveLength(2);
  });

  test("getEmployeeOptionLabel marca solo al inactivo", () => {
    expect(getEmployeeOptionLabel(employee(1, "ANA"))).toBe("ANA");
    expect(getEmployeeOptionLabel(employee(1, "ANA", false))).toBe("ANA (inactivo)");
  });
});

test.describe("buildActivePositionOptions", () => {
  const active = [
    { id: 1, nombre: "COSTURERA", activo: true },
    { id: 2, nombre: "CORTADOR", activo: true },
  ];

  test("activos más el guardado desactivado, primero y marcado", () => {
    const saved = new Map([[5, { id: 5, nombre: "PLANCHADOR", activo: false }]]);
    expect(buildActivePositionOptions(active, 5, saved)).toEqual([
      { id: 5, nombre: "PLANCHADOR (inactivo)" },
      { id: 1, nombre: "COSTURERA" },
      { id: 2, nombre: "CORTADOR" },
    ]);
  });

  test("sin respuesta para el guardado, `Puesto #N`; sin guardado, solo activos", () => {
    expect(buildActivePositionOptions(active, 8, new Map())[0]).toEqual({ id: 8, nombre: "Puesto #8" });
    expect(buildActivePositionOptions(active, undefined, new Map())).toHaveLength(2);
  });
});

test.describe("aviso de tope de un select precargado", () => {
  test("sin desborde (o sin página aún) no hay aviso", () => {
    expect(getSelectorOverflow(undefined)).toBeNull();
    expect(getSelectorOverflow({ count: 2, results: [1, 2] })).toBeNull();
  });

  test("con más filas que las cargadas, devuelve ambos números y el texto los nombra", () => {
    const overflow = getSelectorOverflow({ count: 1234, results: new Array(500).fill(0) });
    expect(overflow).toEqual({ loaded: 500, total: 1234 });
    expect(getSelectorOverflowMessage(overflow!, "empleados activos")).toBe(
      "Se muestran 500 de 1,234 empleados activos: la lista no los incluye a todos.",
    );
  });
});

test.describe("fetchAllSelectorPages", () => {
  type Params = { activo?: string; limit?: number; offset?: number };

  /** Backend falso: `total` filas numeradas, páginas de `limit` desde `offset`. */
  const fakeSelector = (total: number) => {
    const calls: Params[] = [];
    const fetchPage = async (params: Params): Promise<PaginatedListResponse<number>> => {
      calls.push(params);
      const offset = params.offset ?? 0;
      const limit = params.limit ?? 50;
      const results = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, i) => offset + i);
      return { count: total, next: offset + limit < total ? "next" : null, previous: null, results };
    };
    return { calls, fetchPage };
  };

  test("pide páginas llenas con `offset` hasta cubrir `count`, con los filtros", async () => {
    const { calls, fetchPage } = fakeSelector(1100);
    const { results, count } = await fetchAllSelectorPages(fetchPage, { activo: "true" });
    expect(count).toBe(1100);
    expect(results).toHaveLength(1100);
    expect(new Set(results).size).toBe(1100);
    expect(calls).toEqual([
      { activo: "true", limit: 500, offset: 0 },
      { activo: "true", limit: 500, offset: 500 },
      { activo: "true", limit: 500, offset: 1000 },
    ]);
  });

  test("una sola página si todo cabe", async () => {
    const { calls, fetchPage } = fakeSelector(12);
    expect((await fetchAllSelectorPages(fetchPage, {})).results).toHaveLength(12);
    expect(calls).toHaveLength(1);
  });

  test("se detiene con una página vacía aunque `count` diga más (filas borradas entre páginas)", async () => {
    let call = 0;
    const fetchPage = async (): Promise<PaginatedListResponse<number>> =>
      call++ === 0
        ? { count: 900, next: "next", previous: null, results: new Array(500).fill(1) }
        : { count: 900, next: "next", previous: null, results: [] };
    const { results } = await fetchAllSelectorPages<number, Params>(fetchPage, {});
    expect(results).toHaveLength(500);
    expect(call).toBe(2);
  });
});

test.describe("mergeSelectorOptionsState (guardado por ?ids=)", () => {
  const ok = { isLoading: false, isInitialError: false };

  const failed = { isLoading: false, isInitialError: true };

  test("guardado ausente de la página de activos + ?ids= fallido → error, no `Empleado #N` silencioso", () => {
    expect(mergeSelectorOptionsState(ok, failed, true, true)).toEqual(failed);
  });

  test("guardado ya presente en la página de activos + ?ids= fallido → sin error", () => {
    expect(mergeSelectorOptionsState(ok, failed, true, false)).toEqual(ok);
  });

  test("sin guardado, el estado de ?ids= no cuenta", () => {
    expect(mergeSelectorOptionsState(ok, { isLoading: true, isInitialError: true }, false, false)).toEqual(ok);
  });

  test("espera a las dos consultas y conserva el error de la página de activos", () => {
    expect(mergeSelectorOptionsState(ok, { isLoading: true, isInitialError: false }, true, false).isLoading).toBe(true);
    expect(mergeSelectorOptionsState(failed, ok, true, false).isInitialError).toBe(true);
  });
});
