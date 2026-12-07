import { expect, test } from "@playwright/test";
import type {
  ResurtidoCatalogItem,
  ResurtidoCatalogVariant,
  ResurtidoSkuLookup,
} from "../../src/features/pre-orders/interfaces/pre-order.interface";
import {
  chunkSkus,
  lookupSkusInBatches,
  resolvePastedSkus,
  SKU_BATCH_SIZE,
} from "../../src/features/pre-orders/utils/resolvePastedSkus";

const variante = (id: number, sku: string, tipo_linea: ResurtidoCatalogVariant["tipo_linea"], extra: Partial<ResurtidoCatalogVariant> = {}): ResurtidoCatalogVariant => ({
  id,
  sku,
  nombre: sku,
  talla: null,
  color: null,
  tipo_linea,
  ...extra,
});

const producto = (producto: number, nombre: string, variantes: ResurtidoCatalogVariant[], unidad: string | null = "PZA"): ResurtidoCatalogItem => ({
  producto,
  nombre,
  codigo: null,
  tipo: "PT",
  unidad,
  unidad_id: 1,
  tipo_linea: null,
  variantes,
});

const skus = (n: number) => Array.from({ length: n }, (_, i) => `S${i + 1}`);

test.describe("chunkSkus", () => {
  test("parte en tandas de 200 sin perder orden", () => {
    const batches = chunkSkus(skus(450));
    expect(SKU_BATCH_SIZE).toBe(200);
    expect(batches.map((b) => b.length)).toEqual([200, 200, 50]);
    expect(batches.flat()).toEqual(skus(450));
  });

  test("lista vacía = sin tandas", () => {
    expect(chunkSkus([])).toEqual([]);
  });
});

test.describe("lookupSkusInBatches", () => {
  test("pide cada tanda y junta results y no_encontrados", async () => {
    const calls: string[][] = [];
    const lookup = await lookupSkusInBatches(skus(401), async (batch): Promise<ResurtidoSkuLookup> => {
      calls.push(batch);
      return {
        count: 1,
        results: [producto(calls.length, `P${calls.length}`, [variante(calls.length, batch[0], "fabricado")])],
        no_encontrados: [batch[batch.length - 1]],
      };
    });
    expect(calls.map((c) => c.length)).toEqual([200, 200, 1]);
    expect(lookup.results.map((r) => r.producto)).toEqual([1, 2, 3]);
    expect(lookup.no_encontrados).toEqual(["S200", "S400", "S401"]);
    expect(lookup.count).toBe(3);
  });

  test("si una tanda falla, falla todo", async () => {
    const run = lookupSkusInBatches(skus(250), async (batch) => {
      if (batch[0] === "S201") throw new Error("500");
      return { count: 0, results: [], no_encontrados: [] };
    });
    await expect(run).rejects.toThrow("500");
  });
});

test.describe("resolvePastedSkus", () => {
  test("respeta el orden del texto pegado, no el de la respuesta", () => {
    const lookup = {
      results: [
        producto(2, "Pantalón", [variante(20, "B-1", "fabricado", { talla: "M", color: "Azul" })]),
        producto(1, "Camisa", [variante(10, "A-1", "fabricado", { talla: "CH" })]),
      ],
    };
    const r = resolvePastedSkus(
      [
        { sku: "A-1", cantidad: 5 },
        { sku: "X-9", cantidad: 3 },
        { sku: "B-1", cantidad: 7 },
      ],
      lookup,
    );
    expect(r.incoming.map((l) => l.codigo)).toEqual(["A-1", "X-9", "B-1"]);
    expect(r.incoming[0]).toEqual({
      key: "v:10",
      ref: { variante: 10 },
      codigo: "A-1",
      nombre: "Camisa",
      detalle: "CH",
      unidad: "pz",
      tipo: "fabricado",
      cantidad: "5",
    });
    expect(r.incoming[2].detalle).toBe("M · Azul");
  });

  test("lo no encontrado va por sku, como antes, y se valida al enviar", () => {
    const r = resolvePastedSkus([{ sku: "NOPE", cantidad: 4 }], { results: [] });
    expect(r.incoming).toEqual([
      { key: "s:NOPE", ref: { sku: "NOPE" }, codigo: "NOPE", nombre: "", detalle: "", unidad: "pz", tipo: "fabricado", cantidad: "4" },
    ]);
    expect(r.noEncontrados).toEqual(["NOPE"]);
    expect(r.repetidos).toEqual([]);
  });

  test("fabricado y no encontrado con piezas no enteras se quedan en el cuadro", () => {
    const r = resolvePastedSkus(
      [
        { sku: "F-1", cantidad: 2.5 },
        { sku: "NOPE", cantidad: 1.5 },
      ],
      { results: [producto(1, "Camisa", [variante(1, "F-1", "fabricado")])] },
    );
    expect(r.incoming).toEqual([]);
    expect(r.sinEnteras.map((l) => l.sku)).toEqual(["F-1"]);
    // No encontrado con decimales: se queda en el cuadro con su propio motivo y no
    // cuenta como agregado.
    expect(r.noEncontradosSinEnteras).toEqual([{ sku: "NOPE", cantidad: 1.5 }]);
    expect(r.noEncontrados).toEqual([]);
  });

  test("compra entra con decimales y su unidad", () => {
    const r = resolvePastedSkus([{ sku: "TELA-1", cantidad: 12.75 }], {
      results: [producto(5, "Tela", [variante(50, "TELA-1", "compra")], "M")],
    });
    expect(r.incoming).toHaveLength(1);
    expect(r.incoming[0]).toMatchObject({ ref: { variante: 50 }, tipo: "compra", cantidad: "12.75", unidad: "M" });
  });

  test("tipo_linea null se queda en el cuadro con su motivo", () => {
    const r = resolvePastedSkus([{ sku: "SIN-BOM", cantidad: 10 }], {
      results: [producto(1, "Gorra", [variante(1, "SIN-BOM", null)])],
    });
    expect(r.incoming).toEqual([]);
    expect(r.sinTipo).toEqual([{ sku: "SIN-BOM", cantidad: 10 }]);
  });

  test("un SKU de dos variantes va por sku para que el backend avise", () => {
    const r = resolvePastedSkus([{ sku: "DUP", cantidad: 3 }], {
      results: [
        producto(1, "Camisa", [variante(1, "DUP", "fabricado")]),
        producto(2, "Camisa vieja", [variante(2, "DUP", "fabricado")]),
      ],
    });
    expect(r.incoming).toHaveLength(1);
    expect(r.incoming[0]).toMatchObject({ key: "s:DUP", ref: { sku: "DUP" }, nombre: "" });
    expect(r.repetidos).toEqual(["DUP"]);
    expect(r.noEncontrados).toEqual([]);
  });

  test("un SKU repetido con decimales se queda en el cuadro sin piezas enteras", () => {
    const r = resolvePastedSkus([{ sku: "DUP", cantidad: 2.5 }], {
      results: [
        producto(1, "Camisa", [variante(1, "DUP", "fabricado")]),
        producto(2, "Camisa vieja", [variante(2, "DUP", "fabricado")]),
      ],
    });
    expect(r.incoming).toEqual([]);
    expect(r.repetidos).toEqual([]);
    expect(r.sinEnteras).toEqual([{ sku: "DUP", cantidad: 2.5 }]);
    expect(r.noEncontradosSinEnteras).toEqual([]);
  });

  test("compara el SKU exacto", () => {
    const r = resolvePastedSkus([{ sku: "ABC", cantidad: 1 }], {
      results: [producto(1, "Camisa", [variante(1, "abc", "fabricado")])],
    });
    expect(r.incoming[0].ref).toEqual({ sku: "ABC" });
  });
});
