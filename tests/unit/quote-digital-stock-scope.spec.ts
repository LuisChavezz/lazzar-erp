import { expect, test } from "@playwright/test";
import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QuoteDetailsProducts } from "@/src/features/quotes/components/QuoteDetailsProducts";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1069: las columnas de stock digital por renglón de la cotización dicen a
 * la vista que son de toda la empresa (su alcance, decidido en EC-978).
 */

const session = (permissions: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: "1", role: "user", permissions },
});

const render = (value: unknown, element: ReactElement) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(
        SessionProvider,
        { session: value } as Parameters<typeof SessionProvider>[0],
        toReactElement(element),
      ),
    ),
  );

test.describe("columnas de stock digital de la cotización", () => {
  const details = [
    {
      id: 1,
      producto: 10,
      categoria_producto_nombre: "Playeras",
      color_nombre: "Azul",
      color_codigo_hex: "#00f",
      tallas: [
        {
          id: 100,
          talla_nombre: "M",
          cantidad: 5,
          precio_unitario: "10.00",
          sku: "PL-AZ-M",
          sku_muestra: null,
          variante: 77,
          lleva_bordado: false,
          lleva_reflejante: false,
          lleva_corte_manga: false,
          bordado_config: null,
          reflejante_config: null,
        },
      ],
    },
  ] as never;

  test("el encabezado dice que son de toda la empresa", () => {
    const html = render(
      session(["R-CRM-COTIZACIONES"]),
      createElement(QuoteDetailsProducts, {
        details,
        formatAmount: (value) => String(value ?? ""),
        showDigitalStock: true,
      }),
    );
    expect(html).toMatch(/Disponible hoy<span[^>]*>toda la empresa<\/span>/);
    expect(html).toMatch(/Disponible digital<span[^>]*>toda la empresa<\/span>/);
  });
});
