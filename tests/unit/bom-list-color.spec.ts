import { expect, test } from "@playwright/test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Bom, BomDetalle } from "@/src/features/bom/interfaces/bom.interface";
import BomList from "@/src/features/product-variants/components/BomList";
import { toReactElement } from "./support/pwJsx";

/** EC-1151: la tabla del BOM distingue los colores de un mismo material. */
const detalle = (id: number, variante: number | null, color: string | null): BomDetalle => ({
  bom_detalle_id: id,
  cantidad: "1.00",
  obligatorio: true,
  observaciones: null,
  activo: true,
  bom: 9,
  variante_produccion: null,
  componente: 5,
  componente_nombre: "SHIFON",
  componente_variante: variante,
  componente_variante_sku: color && `1SF00-${color.slice(0, 3)}`,
  componente_variante_color: color,
  unidad: 3,
  unidad_clave: "MTR",
});

test("muestra 'Material - Color' y, sin color, el nombre solo", () => {
  const bom: Bom = {
    bom_id: 9,
    materia_prima_detalle: [detalle(1, 700, "NEGRO"), detalle(2, 701, "GRIS"), detalle(3, null, null)],
    version: 1,
    activo: true,
    observaciones: null,
    empresa: 1,
    producto_variante: 77,
    variante_produccion: null,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["bom", 77], [bom]);
  const html = renderToString(
    createElement(
      QueryClientProvider,
      { client },
      toReactElement(createElement(BomList, { productoVarianteId: 77 })),
    ),
  );
  expect([...html.matchAll(/>(SHIFON[^<]*)</g)].map((match) => match[1])).toEqual([
    "SHIFON - NEGRO",
    "SHIFON - GRIS",
    "SHIFON",
  ]);
});
