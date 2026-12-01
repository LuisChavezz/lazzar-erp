import { expect, test } from "@playwright/test";
import { onlineManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { rereadQueries } from "@/src/utils/rereadQueries";

/** EC-1005: la relectura que decide si se puede repetir un envío sin respuesta. */

const LIST = ["cobros", "list", {}];
const CXC = ["accounts-receivable", { cliente: 8 }];

test("guarda en caché todo lo que leyó", async () => {
  const client = new QueryClient();
  await rereadQueries(client, [
    { queryKey: LIST, read: async () => [1] },
    { queryKey: CXC, read: async () => [2] },
  ]);
  expect(client.getQueryData(LIST)).toEqual([1]);
  expect(client.getQueryData(CXC)).toEqual([2]);
});

test("si una falla, rechaza cuando terminaron todas y conserva lo anterior de esa", async () => {
  const client = new QueryClient();
  client.setQueryData(CXC, ["anterior"]);
  let finish: (data: number[]) => void = () => {};
  let settled = false;
  const reread = rereadQueries(client, [
    { queryKey: CXC, read: () => Promise.reject(new Error("500")) },
    { queryKey: LIST, read: () => new Promise((resolve) => (finish = resolve)) },
  ]).finally(() => (settled = true));
  const outcome = expect(reread).rejects.toThrow("500");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(settled).toBe(false);
  finish([1]);
  await outcome;
  expect(client.getQueryData(LIST)).toEqual([1]);
  expect(client.getQueryData(CXC)).toEqual(["anterior"]);
});

test("sin conexión también rechaza; `invalidateQueries` terminaría como si hubiera leído", async () => {
  const client = new QueryClient();
  let reads = 0;
  const read = () => {
    reads += 1;
    return Promise.reject(new Error("Network Error"));
  };
  client.setQueryData(LIST, ["anterior"]);
  const unsubscribe = new QueryObserver(client, {
    queryKey: LIST,
    queryFn: read,
    staleTime: Infinity,
  }).subscribe(() => {});
  onlineManager.setOnline(false);
  try {
    await client.invalidateQueries({ queryKey: LIST });
    expect(reads).toBe(0);
    await expect(rereadQueries(client, [{ queryKey: LIST, read }])).rejects.toThrow("Network Error");
    expect(reads).toBe(1);
  } finally {
    onlineManager.setOnline(true);
    unsubscribe();
  }
});

test("una lectura anterior que seguía en vuelo no pisa la nueva", async () => {
  const client = new QueryClient();
  let answerOld: (data: string[]) => void = () => {};
  const unsubscribe = new QueryObserver(client, {
    queryKey: LIST,
    queryFn: () => new Promise<string[]>((resolve) => (answerOld = resolve)),
  }).subscribe(() => {});
  await rereadQueries(client, [{ queryKey: LIST, read: async () => ["nueva"] }]);
  answerOld(["vieja"]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(client.getQueryData(LIST)).toEqual(["nueva"]);
  unsubscribe();
});
