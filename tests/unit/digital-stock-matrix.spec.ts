import { expect, test } from "@playwright/test";
import type { StockDigitalFila } from "@/src/features/digital-stock/interfaces/digital-stock.interface";
import {
  digitalStockSearchNormalize,
  digitalStockViewFrom,
} from "@/src/features/digital-stock/constants/digitalStockTable";
import { compareBySizeOrder } from "@/src/features/sizes/utils/sizeOrder";
import {
  buildDigitalStockMatrix,
  commonSkuPrefix,
  entradaConceptOf,
} from "@/src/features/digital-stock/utils/digitalStockMatrix";

const catalog = ["2XCH", "XCH", "CH", "M", "G", "XG"].map((nombre, i) => ({ id: i + 1, nombre }));
const compareCatalog = compareBySizeOrder(catalog);
const compareSize = (a: { id: number | null; nombre: string }, b: { id: number | null; nombre: string }) =>
  compareCatalog(a.id ?? a.nombre, b.id ?? b.nombre);

const fila = (over: Partial<StockDigitalFila>): StockDigitalFila => ({
  variante_id: 1,
  sku: "A00007MARM",
  nombre: "",
  producto_id: 10,
  producto_nombre: "BATA",
  categoria_id: 1,
  categoria_nombre: "Bata",
  color_id: 5,
  color: "MARINO",
  talla_id: 4,
  talla: "M",
  activo: true,
  existencia_real: 0,
  comprometido: 0,
  en_produccion: 0,
  en_compra: 0,
  en_transito_interno: 0,
  disponible_hoy: 0,
  disponible_digital: 0,
  proxima_entrada: null,
  ...over,
});

test("agrupa por producto y color, con las tallas en el orden del catálogo", () => {
  // El backend ordena por SKU, así que llegan alfabéticas: CH, G, M.
  const rows = [
    fila({ variante_id: 1, sku: "A00007MARCH", talla_id: 3, talla: "CH", disponible_hoy: 2, disponible_digital: 2 }),
    fila({ variante_id: 2, sku: "A00007MARG", talla_id: 5, talla: "G", disponible_hoy: 1, disponible_digital: 1 }),
    fila({ variante_id: 3, sku: "A00007MARM", talla_id: 4, talla: "M", disponible_hoy: 3, disponible_digital: 3 }),
    fila({ variante_id: 4, sku: "A00007NEGM", color_id: 6, color: "NEGRO", talla_id: 4, talla: "M" }),
  ];
  const [product] = buildDigitalStockMatrix(rows, compareSize);
  expect(product.tallas.map((t) => t.nombre)).toEqual(["CH", "M", "G"]);
  expect(product.colores.map((c) => c.color)).toEqual(["MARINO", "NEGRO"]);
  const [marino, negro] = product.colores;
  expect(marino.codigo).toBe("A00007MAR");
  expect(marino.totales.disponible).toBe(6);
  expect(marino.sinMovimiento).toBe(true);
  expect(negro.porTalla.has(product.tallas[0].key)).toBe(false);
});

test("marca comprometido, entradas y la próxima entrada más cercana", () => {
  const rows = [
    fila({ variante_id: 1, sku: "X1M", talla: "M", talla_id: 4, existencia_real: 5, comprometido: 5 }),
    fila({ variante_id: 2, sku: "X1G", talla: "G", talla_id: 5, en_produccion: 10, proxima_entrada: "2027-01-25" }),
    fila({ variante_id: 3, sku: "X1XG", talla: "XG", talla_id: 6, en_compra: 4, proxima_entrada: "2027-01-07" }),
  ];
  const [{ colores: [color] }] = buildDigitalStockMatrix(rows, compareSize);
  expect(color.conComprometido).toBe(true);
  expect(color.conProduccion).toBe(true);
  expect(color.conCompras).toBe(true);
  expect(color.sinMovimiento).toBe(false);
  expect(color.proximaEntrada?.fecha).toBe("2027-01-07");
  expect(color.proximaEntrada?.fila.variante_id).toBe(3);
});

test("próxima entrada del color: misma regla que el backend (fecha, producción primero, sin fecha al final)", () => {
  const entrada = (over: Partial<StockDigitalFila>) => fila({ en_produccion: 1, ...over });
  const elegir = (rows: StockDigitalFila[]) =>
    buildDigitalStockMatrix(rows, compareSize)[0].colores[0].proximaEntrada;

  // El mismo día gana producción, aunque compras llegue antes en la página.
  expect(
    elegir([
      entrada({ variante_id: 1, talla_id: 4, proxima_entrada: "2027-01-07", proxima_entrada_folio: "OC-9", proxima_entrada_tipo: "compra" }),
      entrada({ variante_id: 2, talla_id: 5, proxima_entrada: "2027-01-07", proxima_entrada_folio: "OP-3", proxima_entrada_tipo: "produccion" }),
    ])?.folio,
  ).toBe("OP-3");

  // Una con fecha gana a una sin fecha; sin ninguna fecha, queda el folio.
  expect(
    elegir([
      entrada({ variante_id: 1, talla_id: 4, proxima_entrada: null, proxima_entrada_folio: "OP-1", proxima_entrada_tipo: "produccion" }),
      entrada({ variante_id: 2, talla_id: 5, proxima_entrada: "2027-03-01", proxima_entrada_folio: "OC-2", proxima_entrada_tipo: "compra" }),
    ])?.folio,
  ).toBe("OC-2");
  const sinFecha = elegir([
    entrada({ proxima_entrada: null, proxima_entrada_folio: "OP-0123", proxima_entrada_tipo: "produccion" }),
  ]);
  expect(sinFecha).toMatchObject({ fecha: null, folio: "OP-0123", tipo: "produccion" });

  // Antes de que el backend mande el folio, la fecha sola sigue funcionando.
  expect(elegir([entrada({ proxima_entrada: "2027-02-02" })])).toMatchObject({ fecha: "2027-02-02", folio: null });
  expect(elegir([fila({})])).toBeNull();
});

test("suma sin residuos de coma flotante", () => {
  const rows = [
    fila({ variante_id: 1, sku: "X1M", talla_id: 4, disponible_hoy: 0.1 }),
    fila({ variante_id: 2, sku: "X1G", talla_id: 5, disponible_hoy: 0.2 }),
  ];
  const [{ colores: [color] }] = buildDigitalStockMatrix(rows, compareSize);
  expect(color.totales.disponible).toBe(0.3);
});

test("prefijo común de SKUs", () => {
  expect(commonSkuPrefix(["A00007MARM", "A00007MARG", "A00007MAR2XG"])).toBe("A00007MAR");
  expect(commonSkuPrefix(["SOLO"])).toBe("SOLO");
  expect(commonSkuPrefix([])).toBe("");
});

test("una búsqueda de menos de 3 letras no se manda (el backend no puede usar su índice)", () => {
  expect(digitalStockSearchNormalize("b")).toBe("");
  expect(digitalStockSearchNormalize("bl")).toBe("");
  expect(digitalStockSearchNormalize("blu")).toBe("blu");
});

test("más de 10 palabras: se mandan las primeras 10 (el backend responde 400 con más)", () => {
  const once = "a1 b2 c3 d4 e5 f6 g7 h8 i9 j10 k11";
  expect(digitalStockSearchNormalize(once)).toBe("a1 b2 c3 d4 e5 f6 g7 h8 i9 j10");
  expect(digitalStockSearchNormalize("blusa  marino")).toBe("blusa  marino");
});

test("la vista sale de ?vista=: por producto salvo sku", () => {
  expect(digitalStockViewFrom(null)).toBe("producto");
  expect(digitalStockViewFrom("sku")).toBe("sku");
  expect(digitalStockViewFrom("otra")).toBe("producto");
});

test("la fecha y el folio van en el renglón de su tipo de orden", () => {
  const colorDe = (rows: StockDigitalFila[]) => buildDigitalStockMatrix(rows, compareSize)[0].colores[0];
  const op = { en_produccion: 5, proxima_entrada: "2027-01-04", proxima_entrada_folio: "OP-1", proxima_entrada_tipo: "produccion" } as const;
  const oc = { en_compra: 5, proxima_entrada: "2027-01-20", proxima_entrada_folio: "OC-1", proxima_entrada_tipo: "compra" } as const;

  expect(entradaConceptOf(colorDe([fila(op)]))).toBe("produccion");
  expect(entradaConceptOf(colorDe([fila(oc)]))).toBe("compras");
  // Con las dos clases, manda el tipo que diga el backend.
  expect(entradaConceptOf(colorDe([fila({ ...op, variante_id: 1, talla_id: 4 }), fila({ ...oc, variante_id: 2, talla_id: 5 })]))).toBe("produccion");
  // Sin tipo (antes del cambio del backend): se deduce si solo hay una clase; con las dos, el total.
  expect(entradaConceptOf(colorDe([fila({ en_compra: 3, proxima_entrada: "2027-02-01" })]))).toBe("compras");
  expect(
    entradaConceptOf(
      colorDe([
        fila({ variante_id: 1, talla_id: 4, en_produccion: 3, proxima_entrada: "2027-02-01" }),
        fila({ variante_id: 2, talla_id: 5, en_compra: 3 }),
      ]),
    ),
  ).toBe("total");
});

test("órdenes por color: una por OP/OC con su pendiente por talla, en el orden de la próxima entrada", () => {
  const op = (pendiente: number) => ({ tipo: "produccion" as const, id: 7, folio: "OP-7", fecha_entrega_estimada: "2027-01-04", pendiente });
  const oc = (pendiente: number) => ({ tipo: "compra" as const, id: 3, folio: "OC-3", fecha_entrega_estimada: "2026-12-28", pendiente });
  const rows = [
    fila({ variante_id: 1, sku: "X1M", talla_id: 4, talla: "M", en_produccion: 25, en_compra: 10, entradas: [oc(10), op(25)] }),
    fila({ variante_id: 2, sku: "X1G", talla_id: 5, talla: "G", en_produccion: 40, entradas: [op(40)] }),
    fila({ variante_id: 3, sku: "X1XG", talla_id: 6, talla: "XG", entradas: [] }),
  ];
  const [product] = buildDigitalStockMatrix(rows, compareSize);
  const [color] = product.colores;
  const ordenes = color.ordenes ?? [];
  // La OC llega antes: va primero.
  expect(ordenes.map((orden) => orden.folio)).toEqual(["OC-3", "OP-7"]);
  const [m, g, xg] = product.tallas.map((talla) => talla.key);
  expect(ordenes[1].porTalla.get(m)).toBe(25);
  expect(ordenes[1].porTalla.get(g)).toBe(40);
  expect(ordenes[1].porTalla.has(xg)).toBe(false);
  expect(ordenes[1].total).toBe(65);
  expect(ordenes[0].total).toBe(10);
});

test("sin `entradas` en alguna fila (vista sin agrupar o antes del backend), no hay renglones por orden", () => {
  const rows = [
    fila({ variante_id: 1, talla_id: 4, en_produccion: 5, entradas: [{ tipo: "produccion", id: 1, folio: "OP-1", fecha_entrega_estimada: null, pendiente: 5 }] }),
    fila({ variante_id: 2, talla_id: 5, en_produccion: 5 }),
  ];
  expect(buildDigitalStockMatrix(rows, compareSize)[0].colores[0].ordenes).toBeNull();
  expect(buildDigitalStockMatrix([fila({})], compareSize)[0].colores[0].ordenes).toBeNull();
});

test("órdenes del mismo día y tipo: por folio, sin folio al final, como el backend", () => {
  const op = (id: number, folio: string | null) => ({ tipo: "produccion" as const, id, folio, fecha_entrega_estimada: "2027-01-04", pendiente: 1 });
  const rows = [fila({ en_produccion: 3, entradas: [op(9, null), op(5, "OP-0200"), op(2, "OP-0100")] })];
  const ordenes = buildDigitalStockMatrix(rows, compareSize)[0].colores[0].ordenes ?? [];
  expect(ordenes.map((orden) => orden.folio)).toEqual(["OP-0100", "OP-0200", null]);
});
