import { expect, test } from "@playwright/test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { BomStep1 } from "@/src/features/bom/components/BomStep1";
import type { ProductSelectorItem } from "@/src/features/products/interfaces/product-selector.interface";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-887: el asistente de BOM conserva lo elegido al regresar del Paso 2:
 * `BomStep1` arranca con `initialSelected`: esos materiales salen fijos arriba y
 * cuentan como seleccionados, sin depender de la búsqueda (que en el
 * servidor del test no llega a correr).
 *
 * Que al regresar se conserve también lo configurado se prueba con el asistente
 * montado en un navegador (`bom-wizard-colors.spec.ts`).
 */

const material = (id: number, nombre: string): ProductSelectorItem => ({
  id,
  nombre,
  codigo: `C${id}`,
  cod_proscai: "",
  descripcion: "",
  activo: true,
  unidad_id: 12,
  unidad_nombre: "Pieza",
  unidad_abreviatura: "pz",
  tipo: 2,
  categoria_producto: null,
});

const withClient = (node: unknown) =>
  createElement(
    QueryClientProvider,
    { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    toReactElement(node),
  );

test("BomStep1 starts with the kept selection pinned and counted", () => {
  const html = renderToString(
    withClient(
      createElement(BomStep1, {
        onNext: () => {},
        onBack: () => {},
        initialSelected: [material(1, "SHIFON"), material(2, "DRY OXFORD")],
      }),
    ),
  );
  expect(html).toContain("2 materiales seleccionados");
  expect(html).toContain("SHIFON");
  expect(html).toContain("DRY OXFORD");
  expect(html).toContain('aria-pressed="true"');
});
