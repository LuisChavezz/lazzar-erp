import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import { QueryClient } from "@tanstack/react-query";
import { pickingOnboardingRejection } from "@/src/features/picking/hooks/usePickingOnboarding";
import { getDestinoOptions, getOrigenOptions } from "@/src/features/picking/utils/pickingDestino";
import {
  dropRejectedPicking,
  PICKING_SELECTOR_KEY,
  pickingSelectorQueryKey,
} from "@/src/features/packing/hooks/usePickingSelector";
import {
  dropRejectedPacking,
  packingSelectorQueryKey,
} from "@/src/features/shipping/hooks/usePackingSelector";
import { selectedProductionRow } from "@/src/features/receipts/utils/receiptCandidates";
import {
  isInitialReceiptOnboardingParams,
  receiptOnboardingQueryParams,
} from "@/src/features/receipts/utils/receiptOnboardingParams";
import { selectorForbiddenMessage } from "@/src/utils/selectorForbiddenMessage";
import type { ReceiptOrderCandidate } from "@/src/features/receipts/interfaces/receipt-onboarding.interface";

/**
 * EC-996: reglas puras de los onboardings de WMS con selectores de servidor —
 * qué rechazo del onboarding de picking es definitivo y qué mensaje trae, cómo
 * se quita de la caché un documento rechazado, qué almacenes ofrece el paso 1,
 * y los filtros de Nueva Recepción.
 */

const config = { headers: new AxiosHeaders() };
const withStatus = (status: number, data: unknown = {}) =>
  new AxiosError(`Request failed with status code ${status}`, "ERR_BAD_REQUEST", config, undefined, {
    status,
    statusText: "",
    data,
    headers: {},
    config,
  });

test.describe("pickingOnboardingRejection", () => {
  test("400 con la clave como string (forma de las vistas)", () => {
    expect(
      pickingOnboardingRejection(withStatus(400, { almacen_origen: "Almacén no encontrado o sin acceso." })),
    ).toEqual({ param: "almacen_origen", message: "Almacén no encontrado o sin acceso." });
  });

  test("400 con la clave como lista (forma de un serializer)", () => {
    expect(pickingOnboardingRejection(withStatus(400, { pedido: ["", "Pedido no encontrado o sin acceso."] }))).toEqual({
      param: "pedido",
      message: "Pedido no encontrado o sin acceso.",
    });
  });

  test("403: el detail del backend, o un texto propio si no viene", () => {
    expect(pickingOnboardingRejection(withStatus(403, { detail: "Sin C-WMS-PICKING." }))).toEqual({
      param: null,
      message: "Sin C-WMS-PICKING.",
    });
    expect(pickingOnboardingRejection(withStatus(403, "<html>"))?.message).toContain("C-WMS-PICKING");
  });

  test("un 400 con otra clave, un 500 o un error de red no son rechazos definitivos", () => {
    expect(pickingOnboardingRejection(withStatus(400, { pedidos_limit: "Debe ser un entero." }))).toBeNull();
    expect(pickingOnboardingRejection(withStatus(500, { pedido: "x" }))).toBeNull();
    expect(pickingOnboardingRejection(new AxiosError("Network Error", AxiosError.ERR_NETWORK, config))).toBeNull();
    expect(pickingOnboardingRejection(new Error("x"))).toBeNull();
  });
});

test.describe("almacenes del paso 1 de picking", () => {
  const almacenes = [
    { id: 1, codigo: "PT", nombre: "PRODUCTO TERMINADO", sucursal: 1 },
    { id: 28, codigo: "AP", nombre: "APARTADOS", sucursal: 1 },
    { id: 40, codigo: "PT2", nombre: "PRODUCTO TERMINADO", sucursal: 2 },
    { id: 12, codigo: "EMP", nombre: "EMPRESA", sucursal: null },
  ];
  const pedido = { sucursal: 1 };

  test("origen y destino nunca coinciden: cada lista quita el otro elegido", () => {
    expect(getDestinoOptions(almacenes, pedido, 1).map((a) => a.id)).toEqual([28, 12]);
    expect(getOrigenOptions(almacenes, pedido, 28).map((a) => a.id)).toEqual([1, 12]);
    expect(getOrigenOptions(almacenes, pedido, 12).map((a) => a.id)).toEqual([1, 28]);
  });

  test("sin el otro elegido (0) solo filtra por la sucursal del pedido", () => {
    expect(getOrigenOptions(almacenes, pedido, 0).map((a) => a.id)).toEqual([1, 28, 12]);
    expect(getDestinoOptions(almacenes, { sucursal: 2 }).map((a) => a.id)).toEqual([40, 12]);
  });
});

const page = (ids: number[], count = ids.length) => ({
  count,
  next: null,
  previous: null,
  results: ids.map((id) => ({ id, folio: `F-${id}` })),
});

test.describe("dropRejectedPicking / dropRejectedPacking", () => {
  test("quita el picking de todas las búsquedas y de la resolución por ids, y descuenta el total", () => {
    const client = new QueryClient();
    const base = pickingSelectorQueryKey({ limit: 50 });
    const search = pickingSelectorQueryKey({ limit: 50, q: "F" });
    const byIds = pickingSelectorQueryKey({ ids: [7] });
    const other = pickingSelectorQueryKey({ limit: 50, q: "nada" });
    client.setQueryData(base, page([9, 7, 5], 120));
    client.setQueryData(search, page([7]));
    client.setQueryData(byIds, page([7]));
    client.setQueryData(other, page([3]));

    dropRejectedPicking(client, 7);

    expect(client.getQueryData(base)).toEqual(page([9, 5], 119));
    expect(client.getQueryData(search)).toEqual(page([], 0));
    expect(client.getQueryData(byIds)).toEqual(page([], 0));
    // Una página que no lo traía se deja tal cual (misma referencia).
    const untouched = client.getQueryData(other);
    dropRejectedPicking(client, 7);
    expect(client.getQueryData(other)).toBe(untouched);
    // Todas quedan viejas para releerse al montarse.
    for (const key of [base, search, byIds, other]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    expect(client.getQueryCache().findAll({ queryKey: PICKING_SELECTOR_KEY })).toHaveLength(4);
  });

  test("el de packing solo toca el selector de embarques", () => {
    const client = new QueryClient();
    const packings = packingSelectorQueryKey({ limit: 50 });
    const pickings = pickingSelectorQueryKey({ limit: 50 });
    client.setQueryData(packings, page([4, 2], 2));
    client.setQueryData(pickings, page([4], 1));

    dropRejectedPacking(client, 4);

    expect(client.getQueryData(packings)).toEqual(page([2], 1));
    expect(client.getQueryData(pickings)).toEqual(page([4], 1));
  });
});

test.describe("selectorForbiddenMessage", () => {
  test("solo un 403, con su detail o un texto propio", () => {
    expect(selectorForbiddenMessage(withStatus(403, { detail: ["Sin C-WMS-ENVIO."] }))).toBe("Sin C-WMS-ENVIO.");
    expect(selectorForbiddenMessage(withStatus(403, null))).toBe("No tienes permiso para consultar esta lista.");
    expect(selectorForbiddenMessage(withStatus(500, { detail: "x" }))).toBeNull();
    expect(selectorForbiddenMessage(null)).toBeNull();
  });
});

test.describe("filtros de Nueva Recepción", () => {
  test("solo viajan los que tienen valor", () => {
    expect(receiptOnboardingQueryParams({ q: "", tipoCompra: null })).toEqual({});
    expect(receiptOnboardingQueryParams({ q: "OC-1", tipoCompra: "PT" })).toEqual({ q: "OC-1", tipo_compra: "PT" });
  });

  test("la carga inicial es la que no lleva texto ni tipo", () => {
    expect(isInitialReceiptOnboardingParams({ q: "", tipoCompra: null })).toBe(true);
    expect(isInitialReceiptOnboardingParams({ q: "x", tipoCompra: null })).toBe(false);
    expect(isInitialReceiptOnboardingParams({ q: "", tipoCompra: "MP" })).toBe(false);
  });
});

test.describe("selectedProductionRow", () => {
  const op = { id: 5, folio: "OP-5" } as never;
  const sm = { id: 9, folio: "SM-9", origen: "OP", op_id: 5 } as never;

  test("una OC no tiene fila en la pestaña Producción; sin selección, tampoco", () => {
    expect(selectedProductionRow(null)).toBeNull();
    expect(selectedProductionRow({ type: "compra", order: { id: 1 } } as ReceiptOrderCandidate)).toBeNull();
  });

  test("OP sola, SM de OP y SM sin OP", () => {
    expect(selectedProductionRow({ type: "produccion", order: op, salidaMaquila: null })).toEqual({ kind: "op", order: op });
    expect(selectedProductionRow({ type: "produccion", order: op, salidaMaquila: sm })).toEqual({
      kind: "sm",
      salidaMaquila: sm,
      order: op,
    });
    expect(selectedProductionRow({ type: "salida-maquila", salidaMaquila: sm })).toEqual({
      kind: "sm",
      salidaMaquila: sm,
      order: null,
    });
  });
});
