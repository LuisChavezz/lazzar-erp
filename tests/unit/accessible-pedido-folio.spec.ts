import { expect, test } from "@playwright/test";
import { SessionProvider } from "next-auth/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccessiblePedidoFolio } from "@/src/features/orders/components/AccessiblePedidoFolio";
import { toReactElement } from "./support/pwJsx";

/**
 * EC-1002: el folio de pedido solo enlaza si el usuario puede abrir
 * `/orders/{id}`. Con el permiso de Facturación y ninguno más, es texto. Con la
 * sesión sin cargar (`undefined` en `SessionProvider`), texto atenuado: ni
 * enlace ni "sin acceso".
 */

const session = (permissions: string[]) => ({
  expires: "2099-01-01T00:00:00.000Z",
  user: { id: "1", role: "user", permissions },
});

const render = (value: unknown, folio: string | null = "P-00010") =>
  renderToStaticMarkup(
    createElement(
      SessionProvider,
      { session: value } as Parameters<typeof SessionProvider>[0],
      toReactElement(
        createElement(AccessiblePedidoFolio, {
          pedidoId: 10,
          folio,
          from: "invoice",
          query: { factura: "7" },
          className: "enlace",
          textClassName: "texto",
        }),
      ),
    ),
  );

test.describe("AccessiblePedidoFolio", () => {
  test("solo con el permiso de Facturación, texto sin enlace", () => {
    expect(render(session(["R-CONTABILIDAD-FACTURACION"]))).toBe('<span class="texto">P-00010</span>');
  });

  test("con un permiso de /orders, enlace con su origen y sus parámetros", () => {
    const html = render(session(["R-CONTABILIDAD-FACTURACION", "R-CRM-PEDIDOS"]));
    expect(html).toContain('href="/orders/10?from=invoice&amp;factura=7"');
    expect(html).toContain('class="enlace ');
  });

  test("mientras la sesión carga, texto atenuado y ocupado", () => {
    const html = render(undefined);
    expect(html).toBe('<span class="texto animate-pulse" aria-busy="true">P-00010</span>');
  });

  test("sin folio, «—» en los tres estados", () => {
    for (const value of [undefined, session([]), session(["R-CRM-PEDIDOS"])]) {
      expect(render(value, null)).toContain("—");
    }
  });
});
