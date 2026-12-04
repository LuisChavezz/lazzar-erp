import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import {
  COBRO_APPLY_FIELDS,
  COBRO_REP_FIELDS,
  refreshCobro,
  refreshCobroEffects,
  refreshCobroLists,
  removeCobroFromLists,
  writeCobroRead,
  writeCobroResult,
} from "@/src/features/collections/hooks/cobroQueryCache";
import {
  COBRO_CREATE_UNCONFIRMED_MESSAGE,
  COBRO_UPDATE_UNCONFIRMED_MESSAGE,
  parseCobroError,
} from "@/src/features/collections/hooks/useSaveCobro";
import type { Cobro } from "@/src/features/collections/interfaces/collection.interface";
import { cobroCancelDialogContent } from "@/src/features/collections/utils/cobroCancelAction";
import { cobroRow } from "./support/cobroFixture";

/**
 * EC-1005: el listado de cobros lleva sus filtros en la llave, así que cada
 * acción debe alcanzar TODAS sus variantes en caché y el detalle, sin borrar lo
 * que su respuesta no trae. Con un `QueryClient` real.
 */

const ALL: QueryKey = ["cobros", "list", {}];
const BY_CLIENTE: QueryKey = ["cobros", "list", { cliente: 43 }];
const OTHER_CLIENTE: QueryKey = ["cobros", "list", { cliente: 9 }];
const DETAIL: QueryKey = ["cobro-detail", 18];

const seededClient = (row: Partial<Cobro> = {}) => {
  const client = new QueryClient();
  client.setQueryData(ALL, [cobroRow(row), cobroRow({ id: 13 })]);
  client.setQueryData(BY_CLIENTE, [cobroRow(row)]);
  client.setQueryData(OTHER_CLIENTE, [cobroRow({ id: 13 })]);
  client.setQueryData(DETAIL, cobroRow({ ...row, observaciones: "del detalle" }));
  return client;
};

/** La respuesta real de una acción: otro serializer, sin la factura de las líneas. */
const actionResponse = (values: Partial<Cobro>): Cobro => {
  const { id, cobro, cxc, importe_aplicado, observaciones, created_at } = cobroRow().cobro_detalles[0];
  return {
    ...cobroRow(values),
    total_cobrado: "0.00",
    cliente_nombre: "OTRO",
    cobro_detalles: [{ id, cobro, cxc, importe_aplicado, observaciones, created_at }],
  };
};

/** Solo cambian `values`; las facturas, el total y las filas ajenas quedan igual. */
const expectWritten = (client: QueryClient, row: Partial<Cobro>, values: Partial<Cobro>) => {
  const expected = { ...cobroRow(row), ...values };
  expect(client.getQueryData(ALL)).toEqual([expected, cobroRow({ id: 13 })]);
  expect(client.getQueryData(BY_CLIENTE)).toEqual([expected]);
  expect(client.getQueryData(OTHER_CLIENTE)).toEqual([cobroRow({ id: 13 })]);
  expect(client.getQueryData(DETAIL)).toEqual({ ...expected, observaciones: "del detalle" });
};

const REP = {
  rep_uuid: "UUID-1",
  rep_facturama_id: "fm-1",
  rep_fecha_timbrado: "2026-12-01T10:00:00-06:00",
};

/** Una lectura que se queda en vuelo hasta que se responde. */
const pendingReads = () => {
  const answers: ((rows: Cobro[]) => void)[] = [];
  return { answers, queryFn: () => new Promise<Cobro[]>((resolve) => answers.push(resolve)) };
};

test.describe("lo que escribe cada acción", () => {
  test("cancelar: estatus y datos de la cancelación, antes de releer", async () => {
    const client = seededClient();
    const cancelled = {
      estatus: "Cancelado" as const,
      motivo_cancelacion: "Duplicado",
      fecha_cancelacion: "2026-12-01T10:00:00-06:00",
      cancelado_por: 4,
      cancelado_por_nombre: "Ana Ruiz",
    };
    const { action } = cobroCancelDialogContent(client, cobroRow());
    await action.applyResult(client, actionResponse({ ...cancelled, folio: "OTRO", ...REP }));
    expectWritten(client, {}, cancelled);
    for (const key of [ALL, BY_CLIENTE, DETAIL]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });

  test("aplicar: estatus y folio", async () => {
    const draft = { estatus: "Borrador" as const, folio: null };
    const client = seededClient(draft);
    const applied = { estatus: "Aplicado" as const, folio: "COB-00009" };
    await writeCobroResult(client, 18, actionResponse({ ...applied, ...REP }), COBRO_APPLY_FIELDS);
    expectWritten(client, draft, applied);
  });

  test("timbrar el REP: solo sus campos", async () => {
    const client = seededClient();
    await writeCobroResult(client, 18, actionResponse({ ...REP, estatus: "Borrador" }), COBRO_REP_FIELDS);
    expectWritten(client, {}, REP);
  });

  test("cancelar el REP: también escribe lo que queda en null", async () => {
    const client = seededClient(REP);
    const cancelled = {
      rep_uuid: null,
      rep_facturama_id: null,
      rep_fecha_timbrado: null,
      rep_cancelado_uuid: "UUID-1",
      rep_fecha_cancelacion: "2026-12-02T10:00:00-06:00",
      rep_cancelacion_motivo: "02",
    };
    await writeCobroResult(client, 18, actionResponse(cancelled), COBRO_REP_FIELDS);
    expectWritten(client, REP, cancelled);
  });

  test("una respuesta con otra forma no escribe nada", async () => {
    const client = seededClient();
    for (const result of [undefined, null, "ok", { id: 18 }]) {
      await writeCobroResult(client, 18, result, COBRO_REP_FIELDS);
    }
    expectWritten(client, {}, {});
  });

  test("eliminar un borrador lo quita de cada lista que lo trae", async () => {
    const client = seededClient();
    await removeCobroFromLists(client, 18);
    expect(client.getQueryData<Cobro[]>(ALL)?.map((row) => row.id)).toEqual([13]);
    expect(client.getQueryData(BY_CLIENTE)).toEqual([]);
    expect(client.getQueryData<Cobro[]>(OTHER_CLIENTE)?.map((row) => row.id)).toEqual([13]);
  });
});

test.describe("la lectura previa a una acción", () => {
  test("escribe el estado sin tocar lo demás, ni las listas que no traen el cobro", () => {
    const client = seededClient();
    const before = client.getQueryState(OTHER_CLIENTE)?.dataUpdateCount;
    writeCobroRead(client, cobroRow({ ...REP, estatus: "Cancelado", cliente: 9 }));
    expectWritten(client, {}, { ...REP, estatus: "Cancelado" });
    expect(client.getQueryState(OTHER_CLIENTE)?.dataUpdateCount).toBe(before);
  });

  test("no da por vigente una lista: conserva su fecha y su invalidación", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 900_000 } } });
    const old = Date.now() - 60_000;
    client.setQueryData(ALL, [cobroRow()], { updatedAt: old });
    client.setQueryData(BY_CLIENTE, [cobroRow()], { updatedAt: old });
    // Fuera de pantalla: quedó invalidada por otra acción y aún no se relee.
    await client.invalidateQueries({ queryKey: BY_CLIENTE });

    writeCobroRead(client, cobroRow({ ...REP }));
    for (const key of [ALL, BY_CLIENTE]) {
      expect(client.getQueryData<Cobro[]>(key)?.[0].rep_uuid).toBe("UUID-1");
      expect(client.getQueryState(key)?.dataUpdatedAt).toBe(old);
    }
    expect(client.getQueryState(ALL)?.isInvalidated).toBe(false);
    expect(client.getQueryState(BY_CLIENTE)?.isInvalidated).toBe(true);

    // Al volver al filtro, se vuelve a pedir.
    let reads = 0;
    const unsubscribe = new QueryObserver<Cobro[]>(client, {
      queryKey: BY_CLIENTE,
      queryFn: () => {
        reads += 1;
        return Promise.resolve([cobroRow()]);
      },
    }).subscribe(() => {});
    expect(reads).toBe(1);
    unsubscribe();
  });

  test("no cancela un filtro en su primera carga: la acción puede tardar", async () => {
    const client = new QueryClient();
    const { answers, queryFn } = pendingReads();
    const unsubscribe = new QueryObserver<Cobro[]>(client, { queryKey: BY_CLIENTE, queryFn }).subscribe(
      () => {},
    );
    writeCobroRead(client, cobroRow());
    answers[0]([cobroRow()]);
    await expect.poll(() => client.getQueryData<Cobro[]>(BY_CLIENTE)?.length).toBe(1);
    expect(answers).toHaveLength(1);
    // Sin un detalle en caché, tampoco lo crea.
    expect(client.getQueryData(DETAIL)).toBeUndefined();
    unsubscribe();
  });
});

test.describe("lo que se relee", () => {
  const RELATED: QueryKey[] = [
    ["cobros-resumen"],
    ["accounts-receivable", {}],
    ["accounts-receivable-detail", 28],
    ["bank-accounts"],
    ["bank-account-summary", 3],
    ["polizas"],
    ["invoice-desglose", 75],
    ["customer", 43],
  ];
  const seedRelated = (client: QueryClient) => {
    for (const key of RELATED) client.setQueryData(key, []);
    client.setQueryData(["cobro-detail", 13], cobroRow({ id: 13 }));
  };
  const expectInvalidated = (client: QueryClient, keys: QueryKey[], value = true) => {
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(value);
  };

  test("un cobro aplicado o cancelado: cada lista, su detalle y todo lo que mueve", async () => {
    const client = seededClient();
    seedRelated(client);
    await refreshCobroEffects(client, 18);
    expectInvalidated(client, [ALL, BY_CLIENTE, OTHER_CLIENTE, DETAIL, ...RELATED]);
    expectInvalidated(client, [["cobro-detail", 13]], false);
  });

  test("un alta no tiene detalle que releer", async () => {
    const client = seededClient();
    seedRelated(client);
    await refreshCobroEffects(client);
    expectInvalidated(client, [ALL, BY_CLIENTE, ...RELATED]);
    expectInvalidated(client, [DETAIL], false);
  });

  test("el REP y los borradores: listas y detalle, nada más", async () => {
    const client = seededClient();
    seedRelated(client);
    await refreshCobro(client, 18);
    expectInvalidated(client, [ALL, BY_CLIENTE, DETAIL]);
    expectInvalidated(client, RELATED, false);
  });

  test("tras eliminar no se relee el detalle: daría 404", async () => {
    const client = seededClient();
    await refreshCobroLists(client);
    expectInvalidated(client, [ALL, BY_CLIENTE]);
    expectInvalidated(client, [DETAIL], false);
  });

  test("un filtro en su primera carga se repite, y su respuesta vieja se ignora", async () => {
    const client = new QueryClient();
    const { answers, queryFn } = pendingReads();
    const unsubscribe = new QueryObserver<Cobro[]>(client, { queryKey: BY_CLIENTE, queryFn }).subscribe(
      () => {},
    );
    const refreshed = refreshCobroLists(client);
    await expect.poll(() => answers.length).toBe(2);
    answers[0]([cobroRow()]);
    answers[1]([cobroRow({ id: 13 }), cobroRow()]);
    await refreshed;
    expect(client.getQueryData<Cobro[]>(BY_CLIENTE)?.map((row) => row.id)).toEqual([13, 18]);
    unsubscribe();
  });
});

test("guardar distingue un corte sin respuesta de un rechazo, en el alta y al editar", () => {
  const config = { headers: new AxiosHeaders() };
  const withStatus = (status: number, data: unknown) =>
    new AxiosError("error", "ERR", config, undefined, { status, statusText: "", headers: {}, config, data });
  for (const error of [
    new AxiosError("Network Error", "ERR_NETWORK"),
    new AxiosError("timeout", "ETIMEDOUT"),
    withStatus(504, "<html>Gateway Timeout</html>"),
  ]) {
    expect(parseCobroError(error, [])).toMatchObject({
      unconfirmed: true,
      formError: COBRO_CREATE_UNCONFIRMED_MESSAGE,
    });
    expect(parseCobroError(error, [], { isUpdate: true })).toMatchObject({
      unconfirmed: true,
      formError: COBRO_UPDATE_UNCONFIRMED_MESSAGE,
    });
  }
  for (const error of [withStatus(400, { cliente: ["No es válido."] }), withStatus(409, ["Ocupado."])]) {
    expect(parseCobroError(error, []).unconfirmed).toBeUndefined();
  }
  // EC-1030: el alta lleva `Idempotency-Key`, así que un 500 se trata como sin
  // respuesta (reintentarlo no duplica); la edición conserva la regla de antes.
  expect(parseCobroError(withStatus(500, "error"), []).unconfirmed).toBe(true);
  expect(parseCobroError(withStatus(500, "error"), [], { isUpdate: true }).unconfirmed).toBeUndefined();
});
