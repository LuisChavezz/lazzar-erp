import { expect, test } from "@playwright/test";
import {
  normalizeQuoteBoardSearch,
  quoteBoardSearchParams,
  quotesTable,
} from "@/src/features/quotes/utils/quoteListParams";
import { normalizeServerTableSearch, readServerTableState } from "@/src/utils/serverTableParams";

/**
 * Búsqueda del tablero Kanban de cotizaciones (EC-1092, issue #644): la misma
 * `q` que manda el listado por el mismo texto, normalizada en un solo lugar y
 * enviada tal cual a `tablero/` y a su "cargar más".
 */

/**
 * `q` que manda el listado por lo tecleado: `useServerTable` normaliza al
 * confirmar la búsqueda, la escribe en la URL y la vuelve a leer de ahí.
 */
const listQ = (raw: string): string => {
  const url = new URLSearchParams();
  const typed = normalizeServerTableSearch(quotesTable, raw);
  if (typed) url.set("q", typed);
  return readServerTableState(quotesTable, (key) => url.get(key)).search;
};

/** Lo que manda el tablero: normalizar una vez y armar `{ q }`. */
const boardParams = (raw: string) => quoteBoardSearchParams(normalizeQuoteBoardSearch(raw));

test("el folio como se pinta (#01850) se busca sin el #", () => {
  expect(normalizeQuoteBoardSearch("#01850")).toBe("01850");
  expect(normalizeQuoteBoardSearch("  # 01850 ")).toBe("01850");
  expect(boardParams("#01850")).toEqual({ q: "01850" });
});

test("un # en medio se conserva", () => {
  expect(boardParams("OC#12")).toEqual({ q: "OC#12" });
});

test("un # solo, espacios o NUL equivalen a no buscar", () => {
  expect(boardParams("#")).toEqual({});
  expect(boardParams("  # ")).toEqual({});
  expect(boardParams("\u0000\u0000")).toEqual({});
  expect(boardParams("")).toEqual({});
});

test("los NUL se quitan del texto", () => {
  expect(boardParams("\u0000#01850")).toEqual({ q: "01850" });
  expect(boardParams("acm\u0000e")).toEqual({ q: "acme" });
});

test("##01850 manda la misma q que el listado", () => {
  expect(listQ("##01850")).toBe("01850");
  expect(boardParams("##01850")).toEqual({ q: listQ("##01850") });
});

test("los parámetros no vuelven a normalizar lo ya normalizado", () => {
  for (const raw of ["###01850", "##01850", "#01850", "  acme ", "#", "\u0000x", `#${"a".repeat(500)}`]) {
    const normalized = normalizeQuoteBoardSearch(raw);
    expect(quoteBoardSearchParams(normalized)).toEqual(normalized ? { q: normalized } : {});
  }
  // Otra pasada sí cambiaría la q: por eso solo se normaliza una vez.
  expect(normalizeQuoteBoardSearch("###01850")).toBe("#01850");
});

test("da la misma q que el listado, tope de largo incluido", () => {
  const largo = `#${"a".repeat(500)}`;
  for (const raw of ["#01850", "##01850", "###01850", "  # # 5 ", "  acme ", "#", "\u0000x", largo]) {
    expect(normalizeQuoteBoardSearch(raw)).toBe(listQ(raw));
  }
  expect(normalizeQuoteBoardSearch(largo).length).toBeLessThan(largo.length);
});
