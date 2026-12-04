import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { QueryClient, QueryObserver, type QueryKey } from "@tanstack/react-query";
import { parsePagoError } from "@/src/features/payments/hooks/useCreatePago";
import { refreshPagoEffects, refreshPagoLists } from "@/src/features/payments/hooks/refreshPagoLists";
import type { Pago } from "@/src/features/payments/interfaces/payment.interface";
import { pagoCancelDialogContent } from "@/src/features/payments/utils/pagoCancelAction";
import { pagoRow } from "./support/pagoFixture";

/**
 * EC-1004: el listado de pagos lleva sus filtros en la llave, así que cancelar y
 * registrar deben alcanzar TODAS sus variantes en caché. Con un `QueryClient` real.
 */

const ALL: QueryKey = ["pagos", "list", {}];
const BY_PROVEEDOR: QueryKey = ["pagos", "list", { proveedor: 9 }];
const DETAIL: QueryKey = ["pago-detail", 12];

const seededClient = () => {
  const client = new QueryClient();
  client.setQueryData(ALL, [pagoRow(), pagoRow({ id: 13 })]);
  client.setQueryData(BY_PROVEEDOR, [pagoRow()]);
  client.setQueryData(DETAIL, pagoRow({ observaciones: "del detalle" }));
  return client;
};

/** La respuesta real de `cancelar/`: sin moneda ni folios de factura. */
const cancelResponse = () => {
  const { id, cxp, pago, importe_aplicado } = pagoRow().pago_detalles[0];
  const response = {
    ...pagoRow({ estatus: "Cancelado", total_pagado: "0.00" }),
    pago_detalles: [{ id, cxp, pago, importe_aplicado }],
    motivo_cancelacion: "Duplicado",
    fecha_cancelacion: "2026-12-01T10:00:00-06:00",
    cancelado_por: 4,
    cancelado_por_nombre: "Ana Ruiz",
  } as Partial<Pago>;
  delete response.moneda;
  delete response.moneda_nombre;
  return response as Pago;
};

const CANCELLED = {
  estatus: "Cancelado" as const,
  motivo_cancelacion: "Duplicado",
  fecha_cancelacion: "2026-12-01T10:00:00-06:00",
  cancelado_por: 4,
  cancelado_por_nombre: "Ana Ruiz",
};

/** Una lectura que se queda en vuelo hasta que se responde. */
const pendingReads = () => {
  const answers: ((rows: Pago[]) => void)[] = [];
  return { answers, queryFn: () => new Promise<Pago[]>((resolve) => answers.push(resolve)) };
};

test("cancelar escribe la cancelación en cada lista y en el detalle, y conserva moneda, folios y total", async () => {
  const client = seededClient();
  await pagoCancelDialogContent(12).action.applyResult(client, cancelResponse());

  expect(client.getQueryData(ALL)).toEqual([{ ...pagoRow(), ...CANCELLED }, pagoRow({ id: 13 })]);
  expect(client.getQueryData(BY_PROVEEDOR)).toEqual([{ ...pagoRow(), ...CANCELLED }]);
  expect(client.getQueryData(DETAIL)).toEqual({
    ...pagoRow({ observaciones: "del detalle" }),
    ...CANCELLED,
  });
  // Escribe ANTES de invalidar: todavía no se relee nada.
  expect(client.getQueryState(ALL)?.isInvalidated).toBe(false);
  expect(client.getQueryState(DETAIL)?.isInvalidated).toBe(false);
});

test("una respuesta sin id o sin esos campos no escribe nada", async () => {
  const client = seededClient();
  const { action } = pagoCancelDialogContent(12);
  await action.applyResult(client, undefined as never);
  await action.applyResult(client, { id: 12 } as never);
  expect(client.getQueryData(ALL)).toEqual([pagoRow(), pagoRow({ id: 13 })]);
  expect(client.getQueryData(DETAIL)).toEqual(pagoRow({ observaciones: "del detalle" }));
});

test("después relee pagos, su detalle, CxP, su movimiento, cuentas y pólizas", async () => {
  const client = seededClient();
  const related: QueryKey[] = [
    ["cuentas-por-pagar", 9],
    ["movimientos-por-pago", 12],
    ["bank-accounts"],
    ["bank-account-summary", 4],
    ["polizas"],
  ];
  for (const key of related) client.setQueryData(key, []);
  client.setQueryData(["pago-detail", 13], pagoRow({ id: 13 }));
  client.setQueryData(["movimientos-por-pago", 13], []);

  pagoCancelDialogContent(12).action.refresh(client);
  for (const key of [ALL, BY_PROVEEDOR, DETAIL, ...related]) {
    await expect.poll(() => client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
  }
  // Los de otro pago no se tocan.
  expect(client.getQueryState(["pago-detail", 13])?.isInvalidated).toBe(false);
  expect(client.getQueryState(["movimientos-por-pago", 13])?.isInvalidated).toBe(false);
});

test("registrar relee pagos, CxP, cuentas y pólizas, como cancelar", async () => {
  const client = seededClient();
  const related: QueryKey[] = [
    ["cuentas-por-pagar", 9],
    ["bank-accounts"],
    ["bank-account-summary", 4],
    ["polizas"],
  ];
  for (const key of related) client.setQueryData(key, []);
  await refreshPagoEffects(client);
  for (const key of [ALL, BY_PROVEEDOR, ...related]) {
    expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
  }
});

test("el alta distingue un corte sin respuesta de un rechazo", () => {
  const config = { headers: new AxiosHeaders() };
  const withStatus = (status: number, data: unknown) =>
    new AxiosError("error", "ERR", config, undefined, { status, statusText: "", headers: {}, config, data });
  for (const error of [
    new AxiosError("Network Error", "ERR_NETWORK"),
    new AxiosError("timeout", "ETIMEDOUT"),
    withStatus(504, "<html>Gateway Timeout</html>"),
    // EC-1030: con `Idempotency-Key`, un 500 también se reintenta sin duplicar.
    withStatus(500, "error"),
  ]) {
    const parsed = parsePagoError(error);
    expect(parsed.unconfirmed).toBe(true);
    expect(parsed.formError).toContain("el pago pudo haberse registrado");
  }
  for (const error of [withStatus(400, { proveedor: ["No es válido."] }), withStatus(409, ["Ocupado."])]) {
    expect(parsePagoError(error).unconfirmed).toBeUndefined();
  }
});

test("la invalidación por prefijo de CxP sigue alcanzando cada filtro", async () => {
  const client = seededClient();
  await client.invalidateQueries({ queryKey: ["pagos"] });
  expect(client.getQueryState(ALL)?.isInvalidated).toBe(true);
  expect(client.getQueryState(BY_PROVEEDOR)?.isInvalidated).toBe(true);
});

test.describe("refreshPagoLists", () => {
  test("repite la primera carga que ya estaba en vuelo e ignora su respuesta vieja", async () => {
    const client = new QueryClient();
    const { answers, queryFn } = pendingReads();
    const observer = new QueryObserver<Pago[]>(client, { queryKey: BY_PROVEEDOR, queryFn });
    const unsubscribe = observer.subscribe(() => {});
    expect(answers).toHaveLength(1);

    const refreshed = refreshPagoLists(client);
    await expect.poll(() => answers.length).toBe(2);
    answers[0]([pagoRow()]);
    answers[1]([pagoRow({ id: 13 }), pagoRow()]);
    await refreshed;
    expect(client.getQueryData<Pago[]>(BY_PROVEEDOR)?.map((row) => row.id)).toEqual([13, 12]);
    unsubscribe();
  });

  test("una primera carga fuera de pantalla no guarda lo viejo: se pide al volver", async () => {
    const client = new QueryClient();
    const { answers, queryFn } = pendingReads();
    const options = { queryKey: BY_PROVEEDOR, queryFn };
    new QueryObserver<Pago[]>(client, options).subscribe(() => {})();

    await refreshPagoLists(client);
    answers[0]([pagoRow()]);
    await Promise.resolve();
    expect(client.getQueryData(BY_PROVEEDOR)).toBeUndefined();

    const unsubscribe = new QueryObserver<Pago[]>(client, options).subscribe(() => {});
    await expect.poll(() => answers.length).toBe(2);
    unsubscribe();
  });

  test("una lista cargada conserva sus filas mientras se relee", async () => {
    const client = seededClient();
    const { answers, queryFn } = pendingReads();
    const observer = new QueryObserver<Pago[]>(client, { queryKey: ALL, queryFn, staleTime: Infinity });
    const unsubscribe = observer.subscribe(() => {});
    const refreshed = refreshPagoLists(client);
    await expect.poll(() => answers.length).toBe(1);
    expect(client.getQueryData<Pago[]>(ALL)).toHaveLength(2);
    answers[0]([pagoRow({ id: 14 })]);
    await refreshed;
    expect(client.getQueryData<Pago[]>(ALL)?.map((row) => row.id)).toEqual([14]);
    unsubscribe();
  });
});
