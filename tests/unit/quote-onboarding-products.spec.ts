import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders } from "axios";
import type {
  QuoteById,
  QuoteOnboardingContext,
  QuoteOnboardingProduct,
} from "@/src/features/quotes/interfaces/quote.interface";
import {
  chunkOnboardingProductIds,
  normalizeOnboardingProductIds,
} from "@/src/features/quotes/utils/onboardingProductIds";
import {
  addResolvedProducts,
  lineProductIds,
  mergeResolvedProducts,
} from "@/src/features/quotes/utils/resolvedQuoteProducts";
import {
  buildInitialSelection,
  quoteProductSearchRejection,
  resolveSelection,
  searchResultRows,
} from "@/src/features/quotes/utils/productSelection";
import {
  lineSizesWithoutVariantNotice,
  NO_ACTIVE_VARIANTS_SIZES_NOTICE,
  NO_COLOR_VARIANTS_SIZES_NOTICE,
  resolveCatalogLineSizes,
} from "@/src/features/quotes/utils/catalogLineSizes";
import {
  isProductValidForReview,
  validateQuoteForReview,
} from "@/src/features/quotes/utils/validateQuoteForReview";

/**
 * EC-1045: el onboarding de cotización ya no se pide como catálogo. Los
 * productos de las partidas llegan por id (`producto_ids`, inactivos y sin
 * variantes activas incluidos) y los nuevos, por búsqueda en servidor.
 */

const gris = { id: 1, nombre: "Gris", codigo: "GRI", codigo_hex: "#888888" };
const azul = { id: 2, nombre: "Azul", codigo: "AZU", codigo_hex: "#0000ff" };
const ch = { id: 10, nombre: "CH" };
const m = { id: 11, nombre: "M" };

const product = (overrides: Partial<QuoteOnboardingProduct> & { id: number }): QuoteOnboardingProduct => ({
  nombre: `PRODUCTO ${overrides.id}`,
  descripcion: "",
  precio_base: "100.00",
  codigo: null,
  cod_proscai: "",
  activo: true,
  variantes: [
    { sku: "S1", color: gris, talla: ch },
    { sku: "S2", color: gris, talla: m },
  ],
  ...overrides,
});

test.describe("ids para `producto_ids`", () => {
  test("ordenados, sin repetir y solo enteros positivos", () => {
    expect(normalizeOnboardingProductIds([30, 4, 30, 0, -2, 1.5, null, undefined, 4])).toEqual([
      4, 30,
    ]);
  });

  test("una lista vacía sigue vacía: quien llama no pide nada", () => {
    expect(normalizeOnboardingProductIds([null, 0])).toEqual([]);
  });

  test("se parten en tramos que el backend acepta (500 por petición)", () => {
    const ids = Array.from({ length: 1001 }, (_, index) => index + 1);
    expect(chunkOnboardingProductIds(ids).map((chunk) => chunk.length)).toEqual([500, 500, 1]);
  });

  test("solo las partidas de catálogo aportan ids; sin documento, `undefined`", () => {
    expect(lineProductIds([{ producto: 7 }, { producto: null }, { producto: 3 }])).toEqual([7, 3]);
    expect(lineProductIds(undefined)).toBeUndefined();
  });
});

test.describe("mapa de productos resueltos", () => {
  test("junta los cargados por id y los elegidos; el elegido gana", () => {
    const loaded = product({ id: 1, nombre: "VIEJO" });
    const picked = product({ id: 1, nombre: "NUEVO" });
    const map = mergeResolvedProducts([loaded, product({ id: 2 })], [picked]);
    expect([...map.keys()]).toEqual([1, 2]);
    expect(map.get(1)?.nombre).toBe("NUEVO");
  });

  test("un id ausente es un producto NO cargado, distinto de uno sin variantes", () => {
    const map = mergeResolvedProducts([product({ id: 5, variantes: [] })], []);
    expect(map.get(5)?.variantes).toEqual([]);
    expect(map.has(6)).toBe(false);
  });

  test("agregar lo que ya está devuelve el MISMO mapa (sin render de más)", () => {
    const p = product({ id: 1 });
    const prev = addResolvedProducts(new Map(), [p]);
    expect(addResolvedProducts(prev, [p])).toBe(prev);
    expect(addResolvedProducts(prev, [product({ id: 2 })])).not.toBe(prev);
  });
});

test.describe("selector con búsqueda en servidor", () => {
  test("los resultados excluyen los elegidos (van fijos arriba) e inactivos, en el orden del servidor", () => {
    const rows = searchResultRows(
      [product({ id: 3, nombre: "ÑANDU" }), product({ id: 1 }), product({ id: 2, activo: false })],
      new Set([1]),
    );
    expect(rows.map((row) => row.id)).toEqual([3]);
  });

  test("la fila conserva `codigo` y `cod_proscai` para buscarlos y mostrarlos (EC-1054)", () => {
    const [row] = searchResultRows([product({ id: 4, cod_proscai: " B00066 ", codigo: "AV001" })], new Set());
    expect(row.codProscai).toBe("B00066");
    expect(row.codigo).toBe("AV001");
  });

  test("la partida en edición queda elegida, con su producto si se cargó", () => {
    const p = product({ id: 9 });
    const selection = buildInitialSelection(
      { tipo: "catalogo", productoId: 9, descripcion: "X", unidad: "PZA", precio: 5 } as never,
      new Map([[9, p]]),
    );
    expect(selection.get(9)?.product).toBe(p);
    expect(selection.get(9)?.row.nombre).toBe("PRODUCTO 9");
  });

  test("si el producto de la partida llega DESPUÉS de montar, se resuelve al render", () => {
    const item = { tipo: "catalogo", productoId: 9, descripcion: "X", unidad: "PZA", precio: 5 } as never;
    // Al montar todavía no había productos por id: la fila sale de la partida.
    const selection = buildInitialSelection(item, new Map());
    expect(selection.get(9)?.product).toBeUndefined();
    const p = product({ id: 9, cod_proscai: "B00009" });
    const [entry] = resolveSelection(selection, new Map([[9, p]]));
    expect(entry.product).toBe(p);
    expect(entry.row.codProscai).toBe("B00009");
    // Sin el producto todavía, la entrada queda igual.
    expect(resolveSelection(selection, new Map())[0].product).toBeUndefined();
  });

  const axios400 = (data: unknown, status = 400) =>
    new AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, undefined, {
      status,
      statusText: "",
      data,
      headers: {},
      config: { headers: new AxiosHeaders() },
    });

  test("un 4xx de la búsqueda trae su motivo y no se ofrece reintentar", () => {
    expect(quoteProductSearchRejection(axios400({ producto_q: "No se permiten caracteres nulos." }))).toBe(
      "No se permiten caracteres nulos.",
    );
    expect(quoteProductSearchRejection(axios400({}))).toBe("El servidor rechazó la búsqueda.");
  });

  test("un fallo pasajero (5xx, 429, red) sí se puede reintentar", () => {
    expect(quoteProductSearchRejection(axios400({}, 500))).toBeUndefined();
    expect(quoteProductSearchRejection(axios400({}, 429))).toBeUndefined();
    expect(quoteProductSearchRejection(new Error("Network Error"))).toBeUndefined();
  });
});

test.describe("tallas al editar una partida de catálogo (decisión 1)", () => {
  const global = Array.from({ length: 64 }, (_, index) => ({ id: 1000 + index, nombre: `T${index}` }));
  const line = {
    colorId: 1,
    tallas: [
      { tallaId: 10, nombre: "CH" },
      { tallaId: 99, nombre: "XG" },
    ],
  };

  test("producto con variantes del color: las tallas de sus variantes, sin aviso", () => {
    const result = resolveCatalogLineSizes(
      { colorId: 1, tallas: [{ tallaId: 10, nombre: "CH" }] },
      product({ id: 1 }),
      global,
    );
    expect(result.sizes.map((size) => size.id)).toEqual([10, 11]);
    expect(result.notice).toBeNull();
  });

  test("una talla de la partida sin variante activa se conserva al final, con aviso", () => {
    const result = resolveCatalogLineSizes(line, product({ id: 1 }), global);
    expect(result.sizes.map((size) => size.id)).toEqual([10, 11, 99]);
    expect(result.notice).toBe(lineSizesWithoutVariantNotice(["XG"]));
    expect(result.notice).toContain("La talla XG");
  });

  test("el aviso concuerda en singular y en plural", () => {
    expect(lineSizesWithoutVariantNotice(["CH"])).toBe(
      "La talla CH de esta partida ya no tiene variante activa: se conserva y puedes cambiar su cantidad o dejarla en cero.",
    );
    expect(lineSizesWithoutVariantNotice(["CH", "XG"])).toBe(
      "Las tallas CH y XG de esta partida ya no tienen variante activa: se conservan y puedes cambiar sus cantidades o dejarlas en cero.",
    );
    expect(lineSizesWithoutVariantNotice(["CH", "M", "XG"])).toContain("Las tallas CH, M y XG ");
  });

  test("producto cargado sin variantes: SOLO las tallas de la partida, con aviso, nunca las 64", () => {
    const result = resolveCatalogLineSizes(line, product({ id: 1, variantes: [] }), global);
    expect(result.sizes).toEqual([
      { id: 10, nombre: "CH" },
      { id: 99, nombre: "XG" },
    ]);
    expect(result.notice).toBe(NO_ACTIVE_VARIANTS_SIZES_NOTICE);
  });

  test("variantes de otro color: también solo las de la partida, con su aviso", () => {
    const result = resolveCatalogLineSizes(
      { ...line, colorId: azul.id },
      product({ id: 1 }),
      global,
    );
    expect(result.sizes.map((size) => size.id)).toEqual([10, 99]);
    expect(result.notice).toBe(NO_COLOR_VARIANTS_SIZES_NOTICE);
  });

  test("producto no cargado: las guardadas en la partida (más las suyas que falten) o el catálogo global", () => {
    expect(resolveCatalogLineSizes(line, undefined, global).sizes).toHaveLength(64);
    const result = resolveCatalogLineSizes({ ...line, availableSizes: [ch] }, undefined, global);
    expect(result.sizes).toEqual([ch, { id: 99, nombre: "XG" }]);
    expect(result.notice).toBe(lineSizesWithoutVariantNotice(["XG"]));
  });
});

test.describe("validación previa a revisión: producto inactivo (decisión 4)", () => {
  test("solo cargado, activo y con variantes activas es válido", () => {
    expect(isProductValidForReview(product({ id: 1 }))).toBe(true);
    expect(isProductValidForReview(product({ id: 1, activo: false }))).toBe(false);
    expect(isProductValidForReview(product({ id: 1, variantes: [] }))).toBe(false);
    expect(isProductValidForReview(undefined)).toBe(false);
  });

  const context = {
    vendedor: { id: 1, username: "vendedor", email: "", empresa_id: 1 },
    catalogos: {
      formas_pago: [],
      metodos_pago: [],
      usos_cfdi: [],
      regimenes_fiscales: [],
      tipos_pedido: [],
      matriz_compatibilidad: {},
    },
    busqueda: { clientes: [] },
  } as unknown as QuoteOnboardingContext;

  const quote = {
    id: 1,
    cliente: null,
    detalles: [
      {
        id: 1,
        producto: 100,
        color: gris.id,
        precio_unitario: "10.00",
        tallas: [
          {
            id: 1,
            talla: ch.id,
            talla_nombre: "CH",
            cantidad: 1,
            precio_unitario: "10.00",
            lleva_bordado: false,
            lleva_reflejante: false,
            lleva_corte_manga: false,
          },
        ],
      },
    ],
  } as unknown as QuoteById;

  const productMessages = (p: QuoteOnboardingProduct) =>
    validateQuoteForReview(quote, context, new Map([[100, p]]))
      .map((error) => error.message)
      .filter((message) => message === "Selecciona un producto válido");

  test("un producto inactivo que ahora llega por id sigue fallando igual que antes", () => {
    expect(productMessages(product({ id: 100, activo: false }))).toEqual([
      "Selecciona un producto válido",
    ]);
  });

  test("un producto activo con la variante de la partida no falla por producto", () => {
    expect(productMessages(product({ id: 100 }))).toEqual([]);
  });
});
