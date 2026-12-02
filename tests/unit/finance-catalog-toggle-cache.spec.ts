import { expect, test } from "@playwright/test";
import {
  MutationObserver,
  QueryClient,
  type MutationObserverOptions,
  type QueryKey,
} from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import toast from "react-hot-toast";
import { v1_api } from "@/src/api/v1.api";
import { restoreActivo, writeOptimisticActivo } from "@/src/utils/activoToggleCache";
import { isBlurTowardDismiss } from "@/src/utils/blurValidation";
import { toggleBankActivoMutationOptions } from "@/src/features/banks/hooks/useToggleBankActivo";
import { BANKS_KEY_ROOT, BANKS_LIST_KEY } from "@/src/features/banks/hooks/useBanks";
import { toggleBankAccountActivoMutationOptions } from "@/src/features/bank-accounts/hooks/useToggleBankAccountActivo";
import {
  BANK_ACCOUNTS_KEY_ROOT,
  BANK_ACCOUNTS_LIST_KEY,
} from "@/src/features/bank-accounts/hooks/useBankAccounts";
import { toggleChartOfAccountActivoMutationOptions } from "@/src/features/chart-of-accounts/hooks/useToggleChartOfAccountActivo";
import {
  CHART_OF_ACCOUNTS_KEY_ROOT,
  CHART_OF_ACCOUNTS_LIST_KEY,
} from "@/src/features/chart-of-accounts/hooks/useChartOfAccounts";
import { toggleCostCenterActivoMutationOptions } from "@/src/features/cost-centers/hooks/useToggleCostCenterActivo";
import {
  COST_CENTERS_KEY_ROOT,
  COST_CENTERS_LIST_KEY,
} from "@/src/features/cost-centers/hooks/useCostCenters";

/**
 * EC-1011: activar/desactivar en los catálogos de Finanzas escribe en TODAS las
 * variantes en caché del catálogo (el listado `[raíz, "list"]` y los selectores
 * de otros módulos) y, si falla, devuelve solo `activo` de esa fila. Con un
 * `QueryClient` real y la petición (`v1_api.patch`) sustituida.
 */

type Row = { id: number; activo: boolean; nombre?: string };

const row = (id: number, activo = true, nombre = `R${id}`): Row => ({ id, activo, nombre });

const activoIn = (client: QueryClient, key: QueryKey, id: number) =>
  client.getQueryData<Row[]>(key)?.find((item) => item.id === id)?.activo;

const httpError = (status: number, data: unknown = {}) => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError(String(status), "ERR_BAD_REQUEST", config, undefined, {
    status,
    statusText: "",
    headers: {},
    config,
    data,
  });
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

/** Sustituye `v1_api.patch` y captura los toasts de error mientras corre `run`. */
const withPatch = async (
  patch: (url: string, body: unknown) => Promise<unknown>,
  run: (errors: string[], calls: [string, unknown][]) => Promise<void>,
) => {
  const originals = { patch: v1_api.patch, error: toast.error, log: console.error };
  // Los hooks registran el error en consola: aquí solo ensuciaría la salida.
  console.error = () => undefined;
  const errors: string[] = [];
  const calls: [string, unknown][] = [];
  v1_api.patch = (async (url: string, body: unknown) => {
    calls.push([url, body]);
    return { data: await patch(url, body) };
  }) as typeof v1_api.patch;
  toast.error = ((message: string) => {
    errors.push(String(message));
    return "";
  }) as typeof toast.error;
  try {
    await run(errors, calls);
  } finally {
    v1_api.patch = originals.patch;
    toast.error = originals.error;
    console.error = originals.log;
    toast.remove();
  }
};

test.describe("writeOptimisticActivo / restoreActivo", () => {
  const LIST: QueryKey = ["centros-costo", "list"];
  const SELECTOR: QueryKey = ["centros-costo", { activo: true }];
  const OTHER_ROOT: QueryKey = ["centros-costo-otra-cosa"];

  const seeded = () => {
    const client = new QueryClient();
    client.setQueryData(LIST, [row(1), row(2), row(3, false)]);
    client.setQueryData(SELECTOR, [row(1), row(2)]);
    client.setQueryData(["centros-costo", { activo: false }], [row(3, false)]);
    client.setQueryData(OTHER_ROOT, [row(1)]);
    return client;
  };

  test("marca la fila en cada variante bajo la raíz que la trae, y no toca las demás", async () => {
    const client = seeded();
    const snapshots = await writeOptimisticActivo(client, ["centros-costo"], 1, false);

    expect(activoIn(client, LIST, 1)).toBe(false);
    expect(activoIn(client, SELECTOR, 1)).toBe(false);
    // La fila NO sale de la vista filtrada por `activo: true`.
    expect(client.getQueryData<Row[]>(SELECTOR)?.map((r) => r.id)).toEqual([1, 2]);
    expect(activoIn(client, LIST, 2)).toBe(true);
    // Otra raíz no se toca aunque traiga el mismo id.
    expect(activoIn(client, OTHER_ROOT, 1)).toBe(true);
    // Solo se guardan las variantes que cambiaron.
    expect(snapshots.map((s) => s.queryKey)).toEqual(expect.arrayContaining([LIST, SELECTOR]));
    expect(snapshots).toHaveLength(2);
  });

  test("restaurar devuelve SOLO activo de esa fila y conserva lo que cambió mientras tanto", async () => {
    const client = seeded();
    const snapshots = await writeOptimisticActivo(client, ["centros-costo"], 1, false);
    // Mientras tanto, otra acción renombró la fila 1 y desactivó la 2.
    client.setQueryData<Row[]>(LIST, (rows) =>
      rows?.map((r) =>
        r.id === 1 ? { ...r, nombre: "RENOMBRADA" } : r.id === 2 ? { ...r, activo: false } : r,
      ),
    );

    restoreActivo(client, 1, snapshots);

    const list = client.getQueryData<Row[]>(LIST);
    expect(list?.find((r) => r.id === 1)).toEqual({ id: 1, activo: true, nombre: "RENOMBRADA" });
    expect(list?.find((r) => r.id === 2)?.activo).toBe(false);
    expect(activoIn(client, SELECTOR, 1)).toBe(true);
  });

  test("no cancela la PRIMERA carga de una variante; sí la recarga de una con datos", async () => {
    const client = seeded();
    const firstLoad = deferred<Row[]>();
    const FIRST: QueryKey = ["centros-costo", { activo: true, nuevo: 1 }];
    const loading = client.fetchQuery({ queryKey: FIRST, queryFn: () => firstLoad.promise });
    const refetch = deferred<Row[]>();
    const refetching = client
      .fetchQuery({ queryKey: LIST, queryFn: () => refetch.promise, staleTime: 0 })
      .catch((error: unknown) => error);

    await writeOptimisticActivo(client, ["centros-costo"], 1, false);

    // La primera carga sigue en vuelo y termina con sus datos.
    expect(client.getQueryState(FIRST)?.fetchStatus).toBe("fetching");
    firstLoad.resolve([row(1)]);
    await loading;
    expect(activoIn(client, FIRST, 1)).toBe(true);
    // La recarga del listado (ya con datos) sí se canceló, y la fila quedó marcada.
    refetch.resolve([row(1)]);
    await refetching;
    expect(activoIn(client, LIST, 1)).toBe(false);
  });

  test("una fila ausente o un id inválido no escribe nada", async () => {
    const client = seeded();
    const before = client.getQueryData(LIST);
    expect(await writeOptimisticActivo(client, ["centros-costo"], 99, false)).toEqual([]);
    await writeOptimisticActivo(client, ["centros-costo"], 0, false);
    expect(client.getQueryData(LIST)).toBe(before);
  });
});

/**
 * Cada catálogo con sus llaves reales: la del listado y la de los selectores
 * que otros módulos conservan.
 */
const CATALOGS = [
  {
    name: "bancos",
    options: toggleBankActivoMutationOptions,
    root: BANKS_KEY_ROOT,
    list: BANKS_LIST_KEY,
    selectors: [["banks"]] as QueryKey[],
    url: "/finanzas/bancos/1/",
  },
  {
    name: "cuentas bancarias",
    options: toggleBankAccountActivoMutationOptions,
    root: BANK_ACCOUNTS_KEY_ROOT,
    list: BANK_ACCOUNTS_LIST_KEY,
    selectors: [["bank-accounts"]] as QueryKey[],
    url: "/finanzas/cuentas-bancarias/1/",
  },
  {
    name: "plan de cuentas",
    options: toggleChartOfAccountActivoMutationOptions,
    root: CHART_OF_ACCOUNTS_KEY_ROOT,
    list: CHART_OF_ACCOUNTS_LIST_KEY,
    // El selector de la póliza.
    selectors: [["cuentas-contables", { acepta_movimientos: true, activo: true }]] as QueryKey[],
    url: "/finanzas/cuentas-contables/1/",
  },
  {
    name: "centros de costo",
    options: toggleCostCenterActivoMutationOptions,
    root: COST_CENTERS_KEY_ROOT,
    list: COST_CENTERS_LIST_KEY,
    // `PolizaList` y `usePolizaForm`.
    selectors: [["centros-costo", { activo: true }]] as QueryKey[],
    url: "/finanzas/centros-costo/1/",
  },
];

for (const catalog of CATALOGS) {
  test.describe(`toggle de ${catalog.name}`, () => {
    const seeded = () => {
      const client = new QueryClient();
      client.setQueryData(catalog.list, [row(1), row(2)]);
      for (const key of catalog.selectors) client.setQueryData(key, [row(1), row(2)]);
      return client;
    };
    // Cada catálogo tiene su propio tipo de fila; aquí basta con `{ id, activo }`.
    type Toggle = MutationObserverOptions<unknown, Error, { id: number; activo: boolean }>;
    const start = (client: QueryClient, activo: boolean) =>
      new MutationObserver(client, catalog.options(client) as unknown as Toggle)
        .mutate({ id: 1, activo })
        .catch(() => undefined);

    test("la llave del listado lleva \"list\" y no es la de ningún selector", () => {
      expect(catalog.list).toEqual([...catalog.root, "list"]);
      for (const key of catalog.selectors) expect(key).not.toEqual(catalog.list);
    });

    test("el optimista llega al listado Y a los selectores; el éxito invalida todas", async () => {
      const response = deferred<Row>();
      await withPatch(
        () => response.promise,
        async (errors, calls) => {
          const client = seeded();
          const done = start(client, false);

          for (const key of [catalog.list, ...catalog.selectors]) {
            await expect.poll(() => activoIn(client, key, 1)).toBe(false);
          }
          expect(calls).toEqual([[catalog.url, { activo: false }]]);

          response.resolve(row(1, false));
          await done;
          for (const key of [catalog.list, ...catalog.selectors]) {
            expect(client.getQueryState(key)?.isInvalidated).toBe(true);
          }
          expect(errors).toEqual([]);
        },
      );
    });

    test("si falla, devuelve solo esa fila en cada variante y muestra el motivo del backend", async () => {
      const response = deferred<Row>();
      await withPatch(
        () => response.promise,
        async (errors) => {
          const client = seeded();
          const done = start(client, false);
          await expect.poll(() => activoIn(client, catalog.list, 1)).toBe(false);
          // Mientras vuela, otra acción desactiva la fila 2 en el listado.
          client.setQueryData<Row[]>(catalog.list, (rows) =>
            rows?.map((r) => (r.id === 2 ? { ...r, activo: false } : r)),
          );

          response.reject(httpError(400, { codigo: ["Ya existe uno con este código en la empresa."] }));
          await done;

          for (const key of [catalog.list, ...catalog.selectors]) {
            expect(activoIn(client, key, 1)).toBe(true);
          }
          expect(activoIn(client, catalog.list, 2)).toBe(false);
          expect(errors).toEqual(["Ya existe uno con este código en la empresa."]);
        },
      );
    });

    test("un 403 muestra su motivo y un 500 el texto en español", async () => {
      for (const [error, expected] of [
        [httpError(403, { detail: "No tienes permiso para modificar datos de finanzas." }), "No tienes permiso para modificar datos de finanzas."],
        [httpError(500, { detail: "Server Error" }), null],
      ] as const) {
        await withPatch(
          () => Promise.reject(error),
          async (errors) => {
            const client = seeded();
            await start(client, false);
            expect(activoIn(client, catalog.list, 1)).toBe(true);
            expect(errors).toHaveLength(1);
            if (expected) expect(errors[0]).toBe(expected);
            else expect(errors[0]).toMatch(/^Error al /);
          },
        );
      }
    });
  });
}

test("centros de costo: el listado y el selector de Pólizas son entradas distintas", () => {
  const client = new QueryClient();
  client.setQueryData(COST_CENTERS_LIST_KEY, [row(1), row(2, false)]);
  client.setQueryData(["centros-costo", { activo: true }], [row(1)]);
  // Cada vista conserva lo suyo: el listado trae también los dados de baja.
  expect(client.getQueryData<Row[]>(COST_CENTERS_LIST_KEY)?.map((r) => r.id)).toEqual([1, 2]);
  expect(client.getQueryData<Row[]>(["centros-costo", { activo: true }])?.map((r) => r.id)).toEqual([1]);
  // La raíz alcanza a las dos.
  expect(client.getQueriesData({ queryKey: COST_CENTERS_KEY_ROOT })).toHaveLength(2);
});

test.describe("isBlurTowardDismiss", () => {
  const blurTo = (relatedTarget: unknown) => isBlurTowardDismiss({ relatedTarget } as never);

  test("hacia un botón que no envía (Cerrar, la X, Limpiar): no valida", () => {
    expect(blurTo({ tagName: "BUTTON", type: "button" })).toBe(true);
    expect(blurTo({ tagName: "button", type: "reset" })).toBe(true);
  });

  test("hacia el botón de enviar, otro campo o fuera de la página: valida", () => {
    expect(blurTo({ tagName: "BUTTON", type: "submit" })).toBe(false);
    expect(blurTo({ tagName: "INPUT", type: "text" })).toBe(false);
    expect(blurTo({ tagName: "SELECT" })).toBe(false);
    expect(blurTo(null)).toBe(false);
  });
});
