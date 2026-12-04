import { expect, test } from "@playwright/test";
import {
  chunkVariantIds,
  fetchDigitalStockByVariants,
  normalizeVariantIds,
} from "@/src/features/digital-stock/utils/digitalStockByVariants";
import { digitalStockByVariantsKey } from "@/src/features/digital-stock/hooks/useDigitalStockByVariants";
import type { StockDigitalFila } from "@/src/features/digital-stock/interfaces/digital-stock.interface";

/** EC-978: stock digital por renglón con `?variantes=`. */

const fila = (variante_id: number, sku = `SKU-${variante_id}`) =>
  ({ variante_id, sku, disponible_hoy: variante_id, disponible_digital: -variante_id }) as StockDigitalFila;

/** Simula el backend: devuelve los ids pedidos que "existen", ordenados por SKU. */
const fakeBackend = (existentes: Set<number>) => {
  const calls: Record<string, string | number>[] = [];
  const fetchPage = async (params: Record<string, string | number>) => {
    calls.push(params);
    const ids = String(params.variantes).split(",").map(Number);
    const results = ids
      .filter((id) => existentes.has(id))
      .map((id) => fila(id, `Z-${1000 - id}`))
      .sort((a, b) => a.sku.localeCompare(b.sku));
    return { count: results.length, next: null, previous: null, results };
  };
  return { calls, fetchPage };
};

test("normaliza: sin null, sin repetidos, sin no positivos y ordenado", () => {
  expect(normalizeVariantIds([5, null, 3, undefined, 5, 0, -2, 1.5, 3])).toEqual([3, 5]);
  expect(normalizeVariantIds([null, undefined])).toEqual([]);
});

test("la llave no depende del orden de los renglones", () => {
  expect(digitalStockByVariantsKey(normalizeVariantIds([3, 1, 2]))).toEqual(
    digitalStockByVariantsKey(normalizeVariantIds([2, 3, 1, 1])),
  );
  expect(digitalStockByVariantsKey([1])[0]).toBe("stock-digital");
});

test("parte en bloques de 200", () => {
  const ids = Array.from({ length: 401 }, (_, i) => i + 1);
  const chunks = chunkVariantIds(ids);
  expect(chunks.map((c) => c.length)).toEqual([200, 200, 1]);
  expect(chunks.flat()).toEqual(ids);
});

test("lista vacía: ninguna petición", async () => {
  const { calls, fetchPage } = fakeBackend(new Set([1]));
  const result = await fetchDigitalStockByVariants([], fetchPage);
  expect(calls).toHaveLength(0);
  expect(result.byVariant.size).toBe(0);
  expect(result.failedIds.size).toBe(0);
});

test("más de 200: una petición por bloque, siempre con page_size=200, y mapa por variante_id", async () => {
  const ids = Array.from({ length: 450 }, (_, i) => i + 1);
  const { calls, fetchPage } = fakeBackend(new Set(ids.filter((id) => id !== 7)));
  const { byVariant: result, failedIds } = await fetchDigitalStockByVariants(ids, fetchPage);
  expect(failedIds.size).toBe(0);
  expect(calls).toHaveLength(3);
  for (const call of calls) {
    expect(call.page_size).toBe(200);
    expect(String(call.variantes)).not.toBe("");
    expect(String(call.variantes).split(",").length).toBeLessThanOrEqual(200);
  }
  expect(calls.map((c) => String(c.variantes).split(",").length)).toEqual([200, 200, 50]);
  expect(result.size).toBe(449);
  // El backend ordena por SKU, no en el orden pedido: se busca por id.
  expect(result.get(450)?.disponible_hoy).toBe(450);
  expect(result.get(1)?.disponible_digital).toBe(-1);
  // Un id omitido por el backend (otra empresa) no aparece.
  expect(result.has(7)).toBe(false);
});

test("un bloque falla: los demás siguen mapeados y sus ids quedan como fallidos", async () => {
  const ids = Array.from({ length: 450 }, (_, i) => i + 1);
  const { fetchPage } = fakeBackend(new Set(ids));
  let call = 0;
  const flaky = async (params: Record<string, string | number>) => {
    call += 1;
    if (call === 2) throw new Error("500");
    return fetchPage(params);
  };
  const { byVariant, failedIds } = await fetchDigitalStockByVariants(ids, flaky);
  expect(byVariant.size).toBe(250);
  expect(byVariant.has(1)).toBe(true);
  expect(byVariant.has(450)).toBe(true);
  expect(failedIds.size).toBe(200);
  expect(failedIds.has(201) && failedIds.has(400)).toBe(true);
  expect(failedIds.has(200) || failedIds.has(401)).toBe(false);
});

test("fallan todos los bloques: la consulta se rechaza", async () => {
  const ids = Array.from({ length: 250 }, (_, i) => i + 1);
  const failing = async () => {
    throw new Error("500");
  };
  await expect(fetchDigitalStockByVariants(ids, failing)).rejects.toThrow("500");
});
