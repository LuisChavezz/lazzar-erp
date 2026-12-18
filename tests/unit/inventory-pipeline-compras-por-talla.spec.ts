import { expect, test } from "@playwright/test";
import { mapInventoryPipelineRow } from "@/src/features/inventory-pipeline/utils/inventory-pipeline.utils";
import type { InventoryPipelineResultadoApi } from "@/src/features/inventory-pipeline/interfaces/inventory-pipeline.interface";
import { sizeCatalogGateState } from "@/src/features/sizes/utils/sizeCatalogGate";
import { SizeCatalogGateNotice } from "@/src/features/sizes/components/SizeCatalogGateNotice";
import { TallasTable } from "@/src/features/inventory-pipeline/components/InventoryPipelineDetailDialog";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { toReactElement } from "./support/pwJsx";

/**
 * Pruebas unitarias de EC-684: las compras pendientes por talla del reporte de
 * existencias, producción y compras. Las tallas son la unión de los cuatro
 * mapas, el total por talla es el del backend (sin compras) y lo que no se
 * puede atribuir a una talla queda como residuo "Sin talla".
 */
const resultado = (
  overrides: Partial<InventoryPipelineResultadoApi>,
): InventoryPipelineResultadoApi => ({
  producto_id: 1,
  codigo: "2125CIE",
  descripcion: "CAMISA",
  disponible_por_talla: { CH: "10.0000", M: "5.0000" },
  produccion_por_talla: { CH: "2.0000", M: "0.0000" },
  total_por_talla: { CH: "12.0000", M: "5.0000" },
  disponible_total: "15.0000",
  produccion_total: "2.0000",
  compras_pendiente_cantidad: "0.0000",
  compras_por_talla: {},
  ordenes_produccion: [],
  ordenes_compra: [],
  ...overrides,
});

test.describe("compras por talla", () => {
  test("una talla que solo se compra aparece con 0 en lo demás", () => {
    const row = mapInventoryPipelineRow(
      resultado({ compras_pendiente_cantidad: "7.0000", compras_por_talla: { CH: "4.0000", G: "3.0000" } }),
    );
    // Sin reordenar en el mapper: el orden de talla lo pone la vista con el
    // catálogo de tallas (`sortBySizeOrder`); aquí queda la unión de llaves.
    expect(row.tallas.map((t) => [t.talla, t.disponible, t.enOp, t.total, t.compras])).toEqual([
      ["CH", 10, 2, 12, 4],
      ["M", 5, 0, 5, 0],
      ["G", 0, 0, 0, 3],
    ]);
  });

  test("el total por talla es el del backend, sin sumar compras", () => {
    const row = mapInventoryPipelineRow(
      resultado({ compras_pendiente_cantidad: "4.0000", compras_por_talla: { CH: "4.0000" } }),
    );
    expect(row.tallas.find((t) => t.talla === "CH")?.total).toBe(12);
    expect(row.total).toBe(17);
  });

  test("lo no desglosado queda como residuo sin talla", () => {
    const row = mapInventoryPipelineRow(
      resultado({ compras_pendiente_cantidad: "70.0000", compras_por_talla: { CH: "40.0000" } }),
    );
    expect(row.comprasSinTalla).toBe(30);
  });

  test("sin residuo cuando todo se desglosa, aun con decimales", () => {
    const row = mapInventoryPipelineRow(
      resultado({
        compras_pendiente_cantidad: "0.3000",
        compras_por_talla: { CH: "0.1000", M: "0.2000" },
      }),
    );
    expect(row.comprasSinTalla).toBe(0);
  });

  test("sin compras_por_talla en la respuesta no hay compras por talla ni residuo", () => {
    const sinCampo = resultado({ compras_pendiente_cantidad: "70.0000" });
    delete sinCampo.compras_por_talla;
    const row = mapInventoryPipelineRow(sinCampo);
    expect(row.comprasPorTallaDisponible).toBe(false);
    expect(row.comprasSinTalla).toBe(0);
    expect(row.comprasPendientes).toBe(70);
    expect(row.tallas.every((t) => t.compras === null)).toBe(true);
  });

  test('"N/A" es una talla más', () => {
    const row = mapInventoryPipelineRow(
      resultado({ compras_pendiente_cantidad: "2.0000", compras_por_talla: { "N/A": "2.0000" } }),
    );
    expect(row.tallas.map((t) => t.talla)).toContain("N/A");
    expect(row.comprasSinTalla).toBe(0);
  });
});

/**
 * EC-1065: el catálogo oficial llega con `codigo: null` y se identifica por
 * `cod_proscai` (nucleo-erp#1754). La fila conserva los dos, como `string`.
 */
test.describe("códigos del producto", () => {
  test("producto oficial: sin codigo, con cod_proscai", () => {
    const row = mapInventoryPipelineRow(resultado({ codigo: null, cod_proscai: "B00066" }));
    expect([row.codigo, row.codProscai]).toEqual(["", "B00066"]);
  });

  test("con los dos códigos y sin cod_proscai (backend anterior)", () => {
    expect(mapInventoryPipelineRow(resultado({ cod_proscai: "A00007" })).codProscai).toBe("A00007");
    const anterior = mapInventoryPipelineRow(resultado({}));
    expect([anterior.codigo, anterior.codProscai]).toEqual(["2125CIE", ""]);
  });
});

/** Renderiza la tabla real del detalle con el catálogo de tallas que deje `seed` en caché. */
const renderTallasTable = (
  tallas: ReturnType<typeof mapInventoryPipelineRow>["tallas"],
  seed: (client: QueryClient) => void,
) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  seed(client);
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      toReactElement(createElement(TallasTable, { tallas, comprasSinTalla: 0, showCompras: true })) as never,
    ),
  );
};
/** Tallas de las filas de la tabla, en el orden en que se pintan. */
const rowSizes = (html: string) => [...html.matchAll(/<tr[^>]*><td[^>]*>([^<]+)<\/td>/g)].map((m) => m[1]);

/**
 * EC-1077: el detalle pinta las tallas en el orden del catálogo de tallas
 * (`sortBySizeOrder`), no en orden alfabético. Caso real: producto 1000 del
 * reporte de producción (2026-12-10), con compras en tallas que también tienen
 * existencia y una talla que solo se compra.
 */
test.describe("orden de tallas del detalle", () => {
  const catalog = ["2XCH", "XCH", "CH", "M", "G", "XG", "2XG", "3XG", "4XG", "5XG", "6XG", "28", "30", "29"].map(
    (nombre, i) => ({ id: i + 1, nombre }),
  );
  const letras = ["2XCH", "XCH", "CH", "M", "G", "XG", "2XG", "3XG", "4XG", "5XG", "6XG"];
  const mapa = (tallas: string[]) => Object.fromEntries(tallas.map((t) => [t, "1.0000"]));
  // Lo que pinta `TallasTable` (el componente real), con el catálogo en caché.
  const ordenDelDetalle = (item: InventoryPipelineResultadoApi) =>
    rowSizes(renderTallasTable(mapInventoryPipelineRow(item).tallas, (c) => c.setQueryData(["sizes", "all"], catalog)));

  test("producto 1000: de chica a grande, no alfabético", () => {
    // Revuelto a propósito: existencia en orden alfabético y sin 4XG, que solo
    // está en compras (que además empieza por 3XG). Solo el orden del catálogo
    // da 2XCH…6XG; la unión de llaves tal cual llega no.
    const alfabetico = letras.filter((t) => t !== "4XG").sort();
    const item = resultado({
      codigo: "1000",
      disponible_por_talla: mapa(alfabetico),
      produccion_por_talla: mapa(alfabetico),
      total_por_talla: mapa(alfabetico),
      compras_pendiente_cantidad: "4.0000",
      compras_por_talla: mapa(["3XG", "2XCH", "4XG", "XG"]),
    });
    expect(mapInventoryPipelineRow(item).tallas.map((t) => t.talla)).not.toEqual(letras);
    expect(ordenDelDetalle(item)).toEqual(letras);
  });

  test("una talla que solo se compra toma su lugar, no el final de la unión", () => {
    const item = resultado({
      compras_pendiente_cantidad: "3.0000",
      compras_por_talla: { "2XCH": "3.0000" },
    });
    expect(mapInventoryPipelineRow(item).tallas.map((t) => t.talla)).toEqual(["CH", "M", "2XCH"]);
    expect(ordenDelDetalle(item)).toEqual(["2XCH", "CH", "M"]);
  });

  test("numéricas parseadas del JSON (JS las adelanta) y N/A al final", () => {
    const item = JSON.parse(
      JSON.stringify(
        resultado({
          disponible_por_talla: { "28": "1.0000", "30": "1.0000", "29": "1.0000" },
          produccion_por_talla: {},
          total_por_talla: {},
          compras_pendiente_cantidad: "2.0000",
          compras_por_talla: { "N/A": "2.0000" },
        }),
      ),
    ) as InventoryPipelineResultadoApi;
    expect(ordenDelDetalle(item)).toEqual(["28", "30", "29", "N/A"]);
  });
});

/**
 * EC-1077 (revisión): sin catálogo de tallas el detalle no pinta filas en un
 * orden que parezca válido. Mientras carga, "Cargando tallas..."; si falla, el
 * aviso con solo "Reintentar".
 */
test.describe("detalle sin catálogo de tallas", () => {
  const catalog = ["CH", "M", "G"].map((nombre, i) => ({ id: i + 1, nombre }));
  const tallas = mapInventoryPipelineRow(
    resultado({ compras_pendiente_cantidad: "3.0000", compras_por_talla: { G: "3.0000" } }),
  ).tallas;
  const renderTable = (seed: (client: QueryClient) => void) => renderTallasTable(tallas, seed);

  test("con el catálogo cargado pinta las filas en su orden", () => {
    const html = renderTable((client) => client.setQueryData(["sizes", "all"], catalog));
    expect(rowSizes(html)).toEqual(["CH", "M", "G"]);
  });

  test("mientras carga no hay filas, solo el texto de carga", () => {
    const html = renderTable(() => {});
    expect(html).toContain("Cargando tallas...");
    expect(rowSizes(html)).toEqual([]);
    expect(html).not.toContain("<button");
  });

  test("estado del catálogo: cargado, error de carga inicial y cargando", () => {
    expect(sizeCatalogGateState({ hasLoaded: true, isInitialError: false })).toBe("ready");
    // Un refetch fallido con datos ya cargados sigue mostrando la tabla.
    expect(sizeCatalogGateState({ hasLoaded: true, isInitialError: true })).toBe("ready");
    expect(sizeCatalogGateState({ hasLoaded: false, isInitialError: true })).toBe("error");
    expect(sizeCatalogGateState({ hasLoaded: false, isInitialError: false })).toBe("loading");
  });

  test("con error, el aviso trae solo \"Reintentar\" y ninguna fila", () => {
    const html = renderToStaticMarkup(
      toReactElement(
        createElement(SizeCatalogGateNotice, { state: "error", onRetry: () => {}, isRetrying: false }),
      ) as never,
    );
    expect(html).toContain("No se pudo cargar el catálogo de tallas");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain("Reintentar");
    expect(html).not.toContain("<tr");
  });
});
