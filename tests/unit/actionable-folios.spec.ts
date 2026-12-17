import { expect, test } from "@playwright/test";
import { Theme } from "@radix-ui/themes";
import { SessionProvider } from "next-auth/react";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { FolioButton } from "@/src/components/FolioButton";
import { FolioLink } from "@/src/components/FolioLink";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";
import { ViewIcon } from "@/src/components/Icons";
import {
  embroideryOrderDetailPath,
  reflectiveOrderDetailPath,
} from "@/src/constants/workOrderRoutes";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import { productionOrderDetailHref } from "@/src/features/production-orders/constants/productionOrderDetailOrigins";
import { canAccessRoute } from "@/src/utils/routeAccess";
import { toReactElement } from "./support/pwJsx";
import { session } from "./support/session";

/**
 * EC-1071: todo texto accionable (folio o nombre que abre un detalle, un
 * diálogo o el menú de la fila) va en azul con UN estilo
 * (`ACTIONABLE_TEXT_CLASS`) cuando el usuario puede abrirlo, y como texto plano
 * cuando no. Se renderiza en el servidor: `SessionProvider` con la sesión dada
 * (`undefined` = aún cargando) y, para el menú de Radix, su `Theme`.
 */

const render = (value: unknown, node: unknown) =>
  renderToStaticMarkup(
    createElement(
      Theme,
      null,
      createElement(
        SessionProvider,
        { session: value } as Parameters<typeof SessionProvider>[0],
        toReactElement(node) as ReactNode,
      ),
    ),
  );

const folioLink = (href: string) =>
  // `children` va como tercer argumento (react/no-children-prop).
  createElement(FolioLink, { href, className: "font-mono", plainClassName: "texto" } as ComponentProps<typeof FolioLink>, "F-1");

const pedidoLink = (props: Partial<ComponentProps<typeof PedidoFolioLink>> = {}) =>
  createElement(PedidoFolioLink, { pedidoId: 10, folio: "P-00010", from: "receipts", className: "font-mono", ...props });

test.describe("PedidoFolioLink", () => {
  test("con un permiso de /orders, enlace azul con su origen y sus parámetros", () => {
    const html = render(
      session(["R-CRM-PEDIDOS"]),
      pedidoLink({ from: "invoice", query: { factura: "7" } }),
    );
    expect(html).toContain('href="/orders/10?from=invoice&amp;factura=7"');
    expect(html).toContain(`class="font-mono ${ACTIONABLE_TEXT_CLASS}"`);
  });

  test("sin acceso a /orders, texto plano con el color de `plainClassName`", () => {
    const html = render(session(["R-CONTABILIDAD-FACTURACION"]), pedidoLink({ plainClassName: "texto" }));
    expect(html).toContain('<span class="font-mono texto">P-00010</span>');
    expect(html).not.toContain("<a ");
  });

  test("mientras la sesión carga, texto atenuado y ocupado", () => {
    expect(render(undefined, pedidoLink())).toContain(
      '<span class="font-mono animate-pulse" aria-busy="true">P-00010</span>',
    );
  });

  test("sin folio, «—» en los tres estados", () => {
    for (const value of [undefined, session([]), session(["R-CRM-PEDIDOS"])]) {
      expect(render(value, pedidoLink({ folio: null }))).toContain("—");
    }
  });
});

test.describe("FolioLink", () => {
  test("con acceso, `next/link` con el estilo de texto accionable", () => {
    const html = render(session(["R-COMPRAS-OC"]), folioLink(purchaseOrderDetailHref(7)));
    expect(html).toContain(`class="font-mono ${ACTIONABLE_TEXT_CLASS}"`);
    expect(html).toContain("<a ");
  });

  test("sin acceso, texto plano sin azul", () => {
    const html = render(session([]), folioLink(purchaseOrderDetailHref(7)));
    expect(html).toContain('<span class="font-mono texto">F-1</span>');
    expect(html).not.toContain("<a ");
  });
});

/**
 * Los siete enlaces que antes no revisaban acceso: el permiso que abre la
 * pantalla de origen no abre el destino. Con ese permiso y nada más, el folio
 * es texto plano (y con el del destino, enlace).
 */
const UNCHECKED_LINKS = [
  { name: "Recepciones → pedido", origin: "/wms/receipts", code: "R-WMS-RECEPCIONES", dest: "/orders/10", destCode: "R-WMS-PEDIDOS" },
  { name: "Cliente → pedido", origin: "/sales/customers/5", code: "R-CRM-CLIENTES", dest: "/orders/10", destCode: "R-CRM-PEDIDOS" },
  { name: "Recepciones de OC → OC", origin: "/procurement/purchase-order-receipts", code: "R-COMPRAS-RECEP", dest: purchaseOrderDetailHref(7, "purchase-order-receipts"), destCode: "R-COMPRAS-OC" },
  { name: "Recepciones → OC (EC-1124)", origin: "/wms/receipts", code: "R-WMS-RECEPCIONES", dest: purchaseOrderDetailHref(7, "receipts", { listQuery: "tab=completas" }), destCode: "R-COMPRAS-OC" },
  { name: "Recepciones → OP (EC-1124)", origin: "/wms/receipts", code: "R-WMS-RECEPCIONES", dest: productionOrderDetailHref(9, "receipts", { lista: "tab=completas" }), destCode: "R-PRODUCCION-OP" },
  { name: "Proveedor → OC", origin: "/procurement/suppliers/3", code: "R-COMPRAS-PROV", dest: purchaseOrderDetailHref(7), destCode: "R-COMPRAS-OC" },
  { name: "Necesidades de compra → OC", origin: "/procurement/purchase-needs", code: "R-COMPRAS", dest: "/procurement/purchase-orders/7", destCode: "R-COMPRAS-OC" },
  { name: "OC → pre-orden", origin: "/procurement/purchase-orders/7", code: "R-COMPRAS-OC", dest: "/manufacturing/pre-orders/4", destCode: "C-PRODUCCION-OP" },
  { name: "Salida a maquila → OB", origin: "/manufacturing/maquila-outputs", code: "R-PRODUCCION-OP", dest: embroideryOrderDetailPath(2), destCode: "R-PRODUCCION-OB" },
  { name: "Salida a maquila → OR", origin: "/manufacturing/maquila-outputs", code: "R-PRODUCCION-OP", dest: reflectiveOrderDetailPath(2), destCode: "R-PRODUCCION-OR" },
];

test.describe("enlaces que cruzan módulos (antes sin revisar acceso)", () => {
  for (const link of UNCHECKED_LINKS) {
    test(`${link.name}: texto con el permiso del origen, enlace con el del destino`, () => {
      const user = session([link.code]).user;
      expect(canAccessRoute(link.origin, user)).toBe(true);
      expect(canAccessRoute(link.dest.split("?")[0], user)).toBe(false);

      const node = link.dest.startsWith("/orders/") ? pedidoLink() : folioLink(link.dest);
      expect(render(session([link.code]), node)).not.toContain("<a ");
      expect(render(session([link.code, link.destCode]), node)).toContain("<a ");
    });
  }
});

test.describe("FolioButton", () => {
  test("botón con el estilo de texto accionable y «›»", () => {
    const html = renderToStaticMarkup(
      toReactElement(createElement(FolioButton, { folio: "PICK-1", onClick: () => {} })) as ReactNode,
    );
    expect(html).toContain(ACTIONABLE_TEXT_CLASS);
    expect(html).toContain("›");
  });
});

const items = [{ label: "Editar", icon: ViewIcon, href: "/x" }];

test.describe("FolioActionMenu", () => {
  test("modo folio: el disparador va en azul", () => {
    const html = render(null, createElement(FolioActionMenu, { folio: "OP-1", items }));
    expect(html).toContain(ACTIONABLE_TEXT_CLASS);
    expect(html).toContain("<button");
  });

  test("modo folio sin acciones: el folio queda como texto plano, no desaparece", () => {
    const html = render(null, createElement(FolioActionMenu, { folio: "OP-1", items: [] }));
    expect(html).toContain("OP-1");
    expect(html).not.toContain("<button");
    expect(html).not.toContain("text-sky");
  });

  test("modo nombre: el disparador va en azul; un nombre derivado, en cursiva", () => {
    const html = render(null, createElement(FolioActionMenu, { name: "ACME", items, derivedNameHint: "Sin título" }));
    expect(html).toContain(ACTIONABLE_TEXT_CLASS);
    expect(html).toContain('class="truncate italic"');
  });

  test("modo nombre sin acciones: texto plano, sin azul", () => {
    const html = render(null, createElement(FolioActionMenu, { name: "ACME", items: [] }));
    expect(html).not.toContain("<button");
    expect(html).not.toContain("text-sky");
  });
});
