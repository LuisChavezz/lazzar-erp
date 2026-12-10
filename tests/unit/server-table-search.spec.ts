import { expect, test } from "@playwright/test";
import { quotesTable } from "@/src/features/quotes/utils/quoteListParams";
import { defineServerTable, normalizeServerTableSearch } from "@/src/utils/serverTableParams";

/**
 * Búsqueda de las tablas en modo servidor (EC-1059): sin bytes NUL (el backend
 * responde 400 a un texto con ellos), sin espacios en los extremos y con tope.
 */

const table = defineServerTable({ filters: {}, search: { param: "q", maxLength: 5 } });

test("una búsqueda solo de NUL queda vacía, es decir, ausente", () => {
  expect(normalizeServerTableSearch(table, "\u0000")).toBe("");
  expect(normalizeServerTableSearch(table, " \u0000\u0000 ")).toBe("");
});

test("un NUL dentro del texto se quita", () => {
  expect(normalizeServerTableSearch(table, "ca\u0000sa")).toBe("casa");
  expect(normalizeServerTableSearch(table, "\u0000 casa")).toBe("casa");
});

test("el recorte de espacios y el tope no cambian", () => {
  expect(normalizeServerTableSearch(table, "  casa  ")).toBe("casa");
  expect(normalizeServerTableSearch(table, "abcdefgh")).toBe("abcde");
  // El corte puede dejar un espacio al final: se recorta de nuevo.
  expect(normalizeServerTableSearch(table, "abcd efgh")).toBe("abcd");
  // Los NUL no cuentan para el tope: se quitan antes de cortar.
  expect(normalizeServerTableSearch(table, "\u0000\u0000abcdef")).toBe("abcde");
});

test("el ajuste propio de una tabla sigue aplicándose después", () => {
  expect(normalizeServerTableSearch(quotesTable, "\u0000#01850")).toBe("01850");
});
