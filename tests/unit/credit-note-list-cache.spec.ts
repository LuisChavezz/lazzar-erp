import { expect, test } from "@playwright/test";
import { MutationObserver, QueryClient, type QueryKey } from "@tanstack/react-query";
import { AxiosError, AxiosHeaders } from "axios";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import toast, { useToasterStore } from "react-hot-toast";
import { v1_api } from "@/src/api/v1.api";
import { deleteNotaCreditoMutationOptions } from "@/src/features/credit-notes/hooks/useDeleteNotaCredito";
import { reconcileNotaCreditoCfdiMutationOptions } from "@/src/features/credit-notes/hooks/useReconcileNotaCreditoCfdi";
import { applyCreditNoteCancelResult } from "@/src/features/credit-notes/utils/creditNoteCancelAction";

/**
 * EC-1003: el listado de notas de crédito lleva sus filtros en la llave, así que
 * borrar y cancelar deben alcanzar TODAS sus variantes en caché. Con un
 * `QueryClient` real y la petición (`v1_api`) sustituida.
 */

const row = (id: number) => ({
  id,
  folio: `NC-${id}`,
  estatus: "Borrador",
  total: "116.00",
  moneda: 2,
  moneda_nombre: "USD",
  vendedor: 8,
  vendedor_nombre: "Ana Ruiz",
});

const ALL: QueryKey = ["credit-notes", "list", {}];
const BY_VENDEDOR: QueryKey = ["credit-notes", "list", { vendedor: 8 }];
const BY_CLIENTE: QueryKey = ["credit-notes", "list", { cliente: 5 }];
const DETAIL: QueryKey = ["credit-note-detail", 1];

const seededClient = () => {
  const client = new QueryClient();
  client.setQueryData(ALL, [row(1), row(2), row(3)]);
  client.setQueryData(BY_VENDEDOR, [row(1), row(2)]);
  client.setQueryData(BY_CLIENTE, [row(3)]);
  client.setQueryData(DETAIL, row(1));
  return client;
};

const ids = (client: QueryClient, key: QueryKey) =>
  client.getQueryData<{ id: number }[]>(key)?.map((item) => item.id);

const withDelete = async (respond: (url: string) => unknown, run: () => Promise<unknown>) => {
  const original = v1_api.delete;
  v1_api.delete = (async (url: string) => {
    await respond(url);
    return { data: undefined };
  }) as typeof v1_api.delete;
  try {
    await run();
  } finally {
    v1_api.delete = original;
  }
};

const startDelete = (client: QueryClient, id: number) =>
  new MutationObserver(client, deleteNotaCreditoMutationOptions(client))
    .mutate(id)
    .catch(() => undefined);

/** Borra la nota 1; `respond` decide el DELETE y ve la caché en pleno vuelo. */
const runDelete = (client: QueryClient, respond: () => void) =>
  withDelete(respond, () => startDelete(client, 1));

/** Pinta los errores del store como JSON sin escapar (los mensajes no traen `</script>`). */
const ErrorToastsProbe = () =>
  createElement("script", {
    type: "application/json",
    dangerouslySetInnerHTML: {
      __html: JSON.stringify(
        useToasterStore().toasts.filter((t) => t.type === "error").map((t) => t.message),
      ),
    },
  });

/** Los errores que hay en el store real de react-hot-toast. */
const readErrorToasts = (): unknown => {
  const html = renderToString(createElement(ErrorToastsProbe));
  return JSON.parse(html.slice(html.indexOf(">") + 1, html.lastIndexOf("<")));
};

/** Una promesa que se resuelve desde fuera. */
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test.describe("borrar una nota", () => {
  test("sale de todas las variantes antes de que responda el servidor", async () => {
    const client = seededClient();
    let inFlight: unknown;
    await runDelete(client, () => {
      inFlight = [ids(client, ALL), ids(client, BY_VENDEDOR), ids(client, BY_CLIENTE)];
    });
    expect(inFlight).toEqual([[2, 3], [2], [3]]);
    expect([ids(client, ALL), ids(client, BY_VENDEDOR)]).toEqual([[2, 3], [2]]);
    for (const key of [ALL, BY_VENDEDOR, BY_CLIENTE]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    // El detalle tiene otra llave: no se recorta.
    expect(client.getQueryData(DETAIL)).toEqual(row(1));
  });

  test("si falla, vuelve a todas en su lugar y con todos sus campos", async () => {
    const client = seededClient();
    let removed = false;
    await runDelete(client, () => {
      removed = ids(client, ALL)?.includes(1) === false;
      throw new AxiosError("500");
    });
    expect(removed).toBe(true);
    expect(client.getQueryData(ALL)).toEqual([row(1), row(2), row(3)]);
    expect(client.getQueryData(BY_VENDEDOR)).toEqual([row(1), row(2)]);
    expect(client.getQueryData(BY_CLIENTE)).toEqual([row(3)]);
    expect(client.getQueryState(BY_VENDEDOR)?.isInvalidated).toBe(true);
  });

  test("si el primer borrado falla después de otro exitoso, solo vuelve su nota, en su lugar", async () => {
    const client = seededClient();
    const firstDelete = deferred<void>();
    await withDelete(
      async (url) => {
        if (!url.endsWith("/2/")) return;
        await firstDelete.promise;
        throw new AxiosError("500");
      },
      async () => {
        const failing = startDelete(client, 2);
        await expect.poll(() => ids(client, ALL)).toEqual([1, 3]);
        await startDelete(client, 1);
        expect(ids(client, ALL)).toEqual([3]);
        // Mientras tanto la lista se releyó, y trae una nota nueva al final.
        client.setQueryData(ALL, [row(3), row(4)]);
        firstDelete.resolve();
        await failing;
      },
    );
    // La nota 1, ya borrada, no reaparece; la 2 vuelve antes de la 3.
    expect(client.getQueryData(ALL)).toEqual([row(2), row(3), row(4)]);
    expect(ids(client, BY_VENDEDOR)).toEqual([2]);
    expect(ids(client, BY_CLIENTE)).toEqual([3]);
  });

  test("si falla, vuelve después de las que iban antes y no se repite donde ya está", async () => {
    const client = seededClient();
    await withDelete(
      () => {
        client.setQueryData(ALL, [row(9), row(1), row(3)]);
        client.setQueryData(BY_VENDEDOR, [row(2), row(1)]);
        throw new AxiosError("500");
      },
      () => startDelete(client, 2),
    );
    expect(ids(client, ALL)).toEqual([9, 1, 2, 3]);
    expect(ids(client, BY_VENDEDOR)).toEqual([2, 1]);
  });

  test("no cancela la primera carga de otra variante y, al llegar, le quita la nota borrada", async () => {
    const client = seededClient();
    const loading: QueryKey = ["credit-notes", "list", { vendedor: 7 }];
    const response = deferred<unknown>();
    const load = client.fetchQuery({ queryKey: loading, queryFn: () => response.promise });
    await runDelete(client, () => {
      expect(client.getQueryState(loading)?.fetchStatus).toBe("fetching");
    });
    expect(client.getQueryState(loading)?.fetchStatus).toBe("fetching");
    // El servidor la leyó antes del borrado y responde después.
    response.resolve([row(1), row(2)]);
    await load;
    await expect.poll(() => ids(client, loading)).toEqual([2]);
  });

  test("si una lista que ya no está en pantalla se releía, al llegar tampoco la trae", async () => {
    const client = seededClient();
    const response = deferred<unknown>();
    let refetch: Promise<unknown> | undefined;
    await runDelete(client, () => {
      // Empezó durante el DELETE: `onMutate` ya no la cancela.
      refetch = client.fetchQuery({ queryKey: BY_VENDEDOR, queryFn: () => response.promise, staleTime: 0 });
    });
    expect(client.getQueryState(BY_VENDEDOR)?.fetchStatus).toBe("fetching");
    response.resolve([row(1), row(2)]);
    await refetch;
    await expect.poll(() => ids(client, BY_VENDEDOR)).toEqual([2]);
    // Esa lectura es anterior al borrado: se repite al volver a la lista.
    await expect.poll(() => client.getQueryState(BY_VENDEDOR)?.isInvalidated).toBe(true);
  });

  test("con un 404 no la devuelve, pero avisa e invalida igual", async () => {
    const client = seededClient();
    const config = { headers: new AxiosHeaders() };
    const data = { detail: "No NotaCredito matches the given query." };
    const response = { status: 404, statusText: "", headers: {}, config, data };
    toast.remove();
    await runDelete(client, () => {
      throw new AxiosError("404", "ERR_BAD_REQUEST", config, undefined, response);
    });
    expect([ids(client, ALL), ids(client, BY_VENDEDOR)]).toEqual([[2, 3], [2]]);
    expect(client.getQueryState(ALL)?.isInvalidated).toBe(true);
    expect(readErrorToasts()).toEqual([data.detail]);
    toast.remove();
  });

  test("tampoco queda en una variante que cargó durante el borrado", async () => {
    const client = seededClient();
    const loaded: QueryKey = ["credit-notes", "list", { vendedor: 7 }];
    await runDelete(client, () => {
      client.setQueryData(loaded, [row(1), row(2)]);
    });
    expect(ids(client, loaded)).toEqual([2]);
  });

  test("una variante que nunca cargó no se crea", async () => {
    const client = seededClient();
    const empty: QueryKey = ["credit-notes", "list", { cliente: 9 }];
    client.getQueryCache().build(client, { queryKey: empty });
    await runDelete(client, () => {
      throw new AxiosError("500");
    });
    expect(client.getQueryData(empty)).toBeUndefined();
  });
});

test("conciliar escribe solo estatus y CFDI en el detalle, sin tocar las listas", async () => {
  const client = seededClient();
  const originals = { get: v1_api.get, post: v1_api.post };
  const retrieve = { ...row(1), estatus: "Emitida", cfdi_pendiente: true, cfdi_uuid: null };
  v1_api.get = (async () => ({ data: retrieve })) as typeof v1_api.get;
  v1_api.post = (async () => ({
    data: {
      resultado: "timbrado",
      aviso: null,
      nota_credito: { id: 1, folio: "OTRO", estatus: "Emitida", total: "0.00", cfdi_pendiente: false, cfdi_uuid: "UUID-1" },
    },
  })) as typeof v1_api.post;
  try {
    await new MutationObserver(client, reconcileNotaCreditoCfdiMutationOptions(client, 1)).mutate();
  } finally {
    Object.assign(v1_api, originals);
  }
  expect(client.getQueryData(DETAIL)).toEqual({ ...retrieve, cfdi_pendiente: false, cfdi_uuid: "UUID-1" });
  expect(client.getQueryData(ALL)).toEqual([row(1), row(2), row(3)]);
  toast.remove();
});

test("cancelar escribe el estatus en todas las variantes y conserva vendedor y moneda", async () => {
  const client = seededClient();
  // La respuesta de `cancelar/` no trae vendedor ni moneda, y otro total no debe pisar el de la fila.
  await applyCreditNoteCancelResult(client, {
    id: 1,
    folio: "NC-1",
    estatus: "Cancelada",
    motivo_cancelacion: "Duplicada",
    total: "0.00",
  } as never);

  const cancelled = { ...row(1), estatus: "Cancelada", motivo_cancelacion: "Duplicada" };
  expect(client.getQueryData(ALL)).toEqual([cancelled, row(2), row(3)]);
  expect(client.getQueryData(BY_VENDEDOR)).toEqual([cancelled, row(2)]);
  expect(client.getQueryData(BY_CLIENTE)).toEqual([row(3)]);
});

test("cancelar escribe el estado del CFDI en las filas y en el detalle en caché (EC-927)", async () => {
  const client = seededClient();
  const detail = { ...row(1), estatus: "Cancelada", cfdi_uuid: "UUID-1", cfdi_cancelado: false, total: "116.00" };
  client.setQueryData(DETAIL, detail);
  await applyCreditNoteCancelResult(client, {
    id: 1,
    estatus: "Cancelada",
    cfdi_cancelado: true,
    cfdi_cancelacion_solicitada: false,
    total: "0.00",
  } as never);

  expect(client.getQueryData(ALL)).toEqual([
    { ...row(1), estatus: "Cancelada", cfdi_cancelado: true, cfdi_cancelacion_solicitada: false },
    row(2),
    row(3),
  ]);
  expect(client.getQueryData(DETAIL)).toEqual({ ...detail, cfdi_cancelado: true, cfdi_cancelacion_solicitada: false });
});
