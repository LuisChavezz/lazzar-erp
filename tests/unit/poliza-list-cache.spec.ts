import { expect, test } from "@playwright/test";
import { MutationObserver, QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import toast from "react-hot-toast";
import { v1_api } from "@/src/api/v1.api";
import { contabilizarPolizaMutationOptions } from "@/src/features/polizas/hooks/useContabilizarPoliza";
import { deletePolizaMutationOptions } from "@/src/features/polizas/hooks/useDeletePoliza";
import { refreshPolizaLists } from "@/src/features/polizas/hooks/polizaQueryCache";
import type { Poliza } from "@/src/features/polizas/interfaces/poliza.interface";
import type { CancelarPolizaResponse } from "@/src/features/polizas/services/actions";
import { polizaCancelDialogContent } from "@/src/features/polizas/utils/polizaCancelAction";
import { polizaRow, polizaWriteResponse } from "./support/polizaFixture";

/**
 * EC-1006: el listado de pólizas lleva sus filtros en la llave, así que eliminar,
 * contabilizar y cancelar deben alcanzar TODAS sus variantes en caché. Con un
 * `QueryClient` real y la petición (`v1_api`) sustituida.
 */

const ALL: QueryKey = ["polizas", "list", {}];
const NOVEMBER: QueryKey = ["polizas", "list", { fecha_inicio: "2026-11-01" }];
const OCTOBER: QueryKey = ["polizas", "list", { fecha_fin: "2026-10-31" }];
const DETAIL: QueryKey = ["poliza-detail", 1];

const draft = (id: number, overrides: Partial<Poliza> = {}) =>
  polizaRow({ id, folio: `DIA-${id}`, estatus: "Borrador", ...overrides });

const seededClient = () => {
  const client = new QueryClient();
  client.setQueryData(ALL, [draft(1), draft(2), draft(3)]);
  client.setQueryData(NOVEMBER, [draft(1), draft(2)]);
  client.setQueryData(OCTOBER, [draft(3)]);
  client.setQueryData(DETAIL, draft(1, { concepto: "del detalle" }));
  return client;
};

const ids = (client: QueryClient, key: QueryKey) =>
  client.getQueryData<Poliza[]>(key)?.map((item) => item.id);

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

/**
 * Sustituye los métodos de `v1_api` mientras corre `run`. La lectura previa al
 * DELETE responde que la póliza sigue en borrador.
 */
const withApi = async (
  api: { delete?: (url: string) => unknown; post?: (url: string) => unknown },
  run: () => Promise<unknown>,
) => {
  const originals = { get: v1_api.get, delete: v1_api.delete, post: v1_api.post };
  v1_api.get = (async (url: string) => ({
    data: draft(Number(/(\d+)\/$/.exec(url)?.[1])),
  })) as typeof v1_api.get;
  if (api.delete) {
    v1_api.delete = (async (url: string) => ({ data: await api.delete?.(url) })) as typeof v1_api.delete;
  }
  if (api.post) {
    v1_api.post = (async (url: string) => ({ data: await api.post?.(url) })) as typeof v1_api.post;
  }
  try {
    await run();
  } finally {
    Object.assign(v1_api, originals);
    toast.remove();
  }
};

const startDelete = (client: QueryClient, id: number) =>
  new MutationObserver(client, deletePolizaMutationOptions(client)).mutate(id).catch(() => undefined);

const startPost = (client: QueryClient, id: number) =>
  new MutationObserver(client, contabilizarPolizaMutationOptions(client))
    .mutate(id)
    .catch(() => undefined);

/** Una promesa que se resuelve desde fuera. */
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test.describe("eliminar un borrador", () => {
  test("sale de todas las variantes antes de que responda el servidor", async () => {
    const client = seededClient();
    let inFlight: unknown;
    await withApi(
      {
        delete: () => {
          inFlight = [ids(client, ALL), ids(client, NOVEMBER), ids(client, OCTOBER)];
        },
      },
      () => startDelete(client, 1),
    );
    expect(inFlight).toEqual([[2, 3], [2], [3]]);
    expect([ids(client, ALL), ids(client, NOVEMBER)]).toEqual([[2, 3], [2]]);
    for (const key of [ALL, NOVEMBER, OCTOBER]) {
      expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
    }
    // El detalle ni se toca ni se relee: respondería 404.
    expect(client.getQueryData(DETAIL)).toEqual(draft(1, { concepto: "del detalle" }));
    expect(client.getQueryState(DETAIL)?.isInvalidated).toBe(false);
  });

  test("si falla, vuelve a todas en su lugar y con todos sus campos", async () => {
    const client = seededClient();
    let removed = false;
    await withApi(
      {
        delete: () => {
          removed = ids(client, ALL)?.includes(1) === false;
          throw httpError(500);
        },
      },
      () => startDelete(client, 1),
    );
    expect(removed).toBe(true);
    expect(client.getQueryData(ALL)).toEqual([draft(1), draft(2), draft(3)]);
    expect(client.getQueryData(NOVEMBER)).toEqual([draft(1), draft(2)]);
    expect(client.getQueryData(OCTOBER)).toEqual([draft(3)]);
    expect(client.getQueryState(NOVEMBER)?.isInvalidated).toBe(true);
  });

  test("si falla después de otro borrado exitoso, solo vuelve su fila, en su lugar", async () => {
    const client = seededClient();
    const firstDelete = deferred<void>();
    await withApi(
      {
        delete: async (url) => {
          if (!url.endsWith("/2/")) return;
          await firstDelete.promise;
          throw httpError(500);
        },
      },
      async () => {
        const failing = startDelete(client, 2);
        await expect.poll(() => ids(client, ALL)).toEqual([1, 3]);
        await startDelete(client, 1);
        expect(ids(client, ALL)).toEqual([3]);
        // Mientras tanto la lista se releyó, y trae una póliza nueva al final.
        client.setQueryData(ALL, [draft(3), draft(4)]);
        firstDelete.resolve();
        await failing;
      },
    );
    // La 1, ya borrada, no reaparece; la 2 vuelve antes de la 3.
    expect(ids(client, ALL)).toEqual([2, 3, 4]);
    expect(ids(client, NOVEMBER)).toEqual([2]);
    expect(ids(client, OCTOBER)).toEqual([3]);
  });

  test("con un 404 no la devuelve, pero invalida igual", async () => {
    const client = seededClient();
    await withApi(
      {
        delete: () => {
          throw httpError(404, { detail: "No encontrado." });
        },
      },
      () => startDelete(client, 1),
    );
    expect([ids(client, ALL), ids(client, NOVEMBER)]).toEqual([[2, 3], [2]]);
    expect(client.getQueryState(ALL)?.isInvalidated).toBe(true);
  });

  test("no queda en una variante que cargó durante el borrado, y una que nunca cargó no se crea", async () => {
    const client = seededClient();
    const loaded: QueryKey = ["polizas", "list", { fecha_fin: "2026-12-31" }];
    const empty: QueryKey = ["polizas", "list", { fecha_fin: "2025-12-31" }];
    client.getQueryCache().build(client, { queryKey: empty });
    await withApi({ delete: () => client.setQueryData(loaded, [draft(1), draft(2)]) }, () =>
      startDelete(client, 1),
    );
    expect(ids(client, loaded)).toEqual([2]);
    expect(client.getQueryData(empty)).toBeUndefined();
  });

  test("no cancela la primera carga de otra variante, y al terminar la repite", async () => {
    const client = seededClient();
    const loading: QueryKey = ["polizas", "list", { fecha_fin: "2026-12-31" }];
    const answers: ((rows: Poliza[]) => void)[] = [];
    const observer = new QueryObserver<Poliza[]>(client, {
      queryKey: loading,
      queryFn: () => new Promise((resolve) => answers.push(resolve)),
    });
    const unsubscribe = observer.subscribe(() => {});
    let duringDelete: unknown;
    await withApi(
      {
        delete: () => {
          duringDelete = [client.getQueryState(loading)?.fetchStatus, answers.length];
        },
      },
      async () => {
        const deleting = startDelete(client, 1);
        await expect.poll(() => answers.length).toBe(2);
        // La primera lectura salió antes del borrado: su respuesta no cuenta.
        answers[0]([draft(1), draft(2)]);
        answers[1]([draft(2)]);
        await deleting;
      },
    );
    expect(duringDelete).toEqual(["fetching", 1]);
    expect(ids(client, loading)).toEqual([2]);
    unsubscribe();
  });
});

test.describe("contabilizar", () => {
  test("escribe solo el estatus en cada lista y en el detalle, y luego los relee", async () => {
    const client = seededClient();
    let optimistic: unknown;
    await withApi(
      {
        post: (url) => {
          expect(url).toBe("/finanzas/polizas/1/contabilizar/");
          optimistic = client.getQueryData<Poliza[]>(ALL)?.[0].estatus;
          // Otro total no debe pisar el de la fila.
          return polizaWriteResponse({ id: 1, estatus: "Contabilizada", total_cargos: "0.00" });
        },
      },
      () => startPost(client, 1),
    );
    expect(optimistic).toBe("Borrador");
    const posted = draft(1, { estatus: "Contabilizada" });
    expect(client.getQueryData(ALL)).toEqual([posted, draft(2), draft(3)]);
    expect(client.getQueryData(NOVEMBER)).toEqual([posted, draft(2)]);
    expect(client.getQueryData(OCTOBER)).toEqual([draft(3)]);
    expect(client.getQueryData(DETAIL)).toEqual({ ...posted, concepto: "del detalle" });
    for (const key of [ALL, NOVEMBER, OCTOBER, DETAIL]) {
      expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
    }
  });

  test("si lo rechaza, no cambia nada y relee", async () => {
    const client = seededClient();
    await withApi(
      {
        post: () => {
          throw httpError(400, { poliza_detalles: ["La suma de cargos no es igual."] });
        },
      },
      () => startPost(client, 1),
    );
    expect(client.getQueryData(ALL)).toEqual([draft(1), draft(2), draft(3)]);
    expect(client.getQueryState(DETAIL)?.isInvalidated).toBe(true);
  });
});

test.describe("cancelar", () => {
  const content = () => polizaCancelDialogContent(new QueryClient(), draft(1), "DIA-1");
  const cancelled = {
    estatus: "Cancelada" as const,
    motivo_cancelacion: "Duplicada",
    fecha_cancelacion: "2026-12-01T10:00:00-06:00",
    cancelado_por: 4,
    cancelado_por_nombre: "Ana Ruiz",
  };

  test("escribe la cancelación en cada lista y en el detalle, sin reemplazar la fila", async () => {
    const client = seededClient();
    const response: CancelarPolizaResponse = {
      ...polizaWriteResponse({ id: 1, total_cargos: "0.00", ...cancelled }),
      contrapoliza_id: 9,
    };
    await content().action.applyResult(client, response);
    expect(client.getQueryData(ALL)).toEqual([draft(1, cancelled), draft(2), draft(3)]);
    expect(client.getQueryData(NOVEMBER)).toEqual([draft(1, cancelled), draft(2)]);
    expect(client.getQueryData(DETAIL)).toEqual(draft(1, { concepto: "del detalle", ...cancelled }));
    // Escribe ANTES de invalidar: todavía no se relee nada.
    expect(client.getQueryState(ALL)?.isInvalidated).toBe(false);
  });

  test("después relee las listas (ahí llega la contrapóliza) y solo su detalle", async () => {
    const client = seededClient();
    client.setQueryData(["poliza-detail", 2], draft(2));
    content().action.refresh(client);
    for (const key of [ALL, NOVEMBER, OCTOBER, DETAIL]) {
      await expect.poll(() => client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
    }
    expect(client.getQueryState(["poliza-detail", 2])?.isInvalidated).toBe(false);
  });

  test("una respuesta sin los campos de estado no escribe nada", async () => {
    const client = seededClient();
    await content().action.applyResult(client, undefined as never);
    await content().action.applyResult(client, { id: 1 } as never);
    expect(client.getQueryData(ALL)).toEqual([draft(1), draft(2), draft(3)]);
  });
});

test.describe("relectura de las listas", () => {
  test("repite la primera carga que ya estaba en vuelo e ignora su respuesta vieja", async () => {
    const client = new QueryClient();
    const answers: ((rows: Poliza[]) => void)[] = [];
    const observer = new QueryObserver<Poliza[]>(client, {
      queryKey: NOVEMBER,
      queryFn: () => new Promise((resolve) => answers.push(resolve)),
    });
    const unsubscribe = observer.subscribe(() => {});
    expect(answers).toHaveLength(1);
    const refreshed = refreshPolizaLists(client);
    await expect.poll(() => answers.length).toBe(2);
    answers[0]([draft(1)]);
    answers[1]([draft(4), draft(1)]);
    await refreshed;
    expect(ids(client, NOVEMBER)).toEqual([4, 1]);
    unsubscribe();
  });

  test("la invalidación por prefijo de otros módulos sigue alcanzando cada filtro", async () => {
    const client = seededClient();
    await client.invalidateQueries({ queryKey: ["polizas"] });
    for (const key of [ALL, NOVEMBER, OCTOBER]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });
});
