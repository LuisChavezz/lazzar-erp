import { expect, test } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteLineProductCodes } from "@/src/features/quotes/components/QuoteLineProductCodes";
import { findLineProduct } from "@/src/features/quotes/utils/lineProduct";
import { buildProductByIdMap } from "@/src/features/quotes/utils/requiredColor";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1058: la tabla de partidas pinta los códigos del producto bajo la
 * descripción, resueltos del catálogo del onboarding por `productoId`.
 */

const productsById = buildProductByIdMap([
  // Homónimos del catálogo oficial: `codigo` nulo, distinto `cod_proscai`.
  { id: 1, nombre: "PLAYERA POLO", codigo: null, cod_proscai: "A00026" },
  { id: 2, nombre: "PLAYERA POLO", codigo: null, cod_proscai: "B00026" },
  { id: 3, nombre: "SIN CODIGO", codigo: null, cod_proscai: "" },
]);

const renderLine = (item: Parameters<typeof findLineProduct>[0]) =>
  renderToStaticMarkup(
    toReactElement(createElement(QuoteLineProductCodes, { product: findLineProduct(item, productsById) })),
  );

test.describe("Códigos del producto en la tabla de partidas (EC-1058)", () => {
  test("producto oficial: muestra su cod_proscai", () => {
    const html = renderLine({ tipo: "catalogo", productoId: 1 });
    expect(html).toContain(">A00026<");
    expect(html).toContain('title="Código Proscai A00026"');
  });

  test("dos homónimos muestran códigos distintos", () => {
    expect(renderLine({ tipo: "catalogo", productoId: 1 })).toContain("A00026");
    expect(renderLine({ tipo: "catalogo", productoId: 2 })).toContain("B00026");
  });

  test("muestra: sin segunda línea", () => {
    expect(renderLine({ tipo: "muestra", productoId: null })).toBe("");
  });

  test("producto fuera del catálogo o sin códigos: sin segunda línea", () => {
    expect(renderLine({ tipo: "catalogo", productoId: 999 })).toBe("");
    expect(renderLine({ tipo: "catalogo", productoId: 3 })).toBe("");
    expect(renderLine(undefined)).toBe("");
  });

  test("findLineProduct devuelve el producto con su tipo, el mismo que usa el diálogo de tallas", () => {
    expect(findLineProduct({ tipo: "catalogo", productoId: 2 }, productsById)?.cod_proscai).toBe("B00026");
  });
});
