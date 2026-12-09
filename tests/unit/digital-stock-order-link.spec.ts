import { expect, test } from "@playwright/test";
import { SessionProvider } from "next-auth/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DigitalStockOrderLink } from "@/src/features/digital-stock/components/DigitalStockOrderLink";
import { toReactElement } from "./support/pwJsx";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { canAccessRoute } from "@/src/utils/routeAccess";
import { digitalStockTable } from "@/src/features/digital-stock/constants/digitalStockTable";
import { resolveDigitalStockDefaultBranch } from "@/src/features/digital-stock/utils/digitalStockBranch";
import {
  buildDigitalStockOrderLink,
  digitalStockModuleForOrigin,
  orderDigitalStockLinkProps,
  pickDigitalStockRoute,
  resolveDigitalStockOrderAction,
} from "@/src/features/digital-stock/utils/digitalStockOrderLink";

/**
 * EC-1069, existencias por orden: "Ver stock digital" desde el pedido, con y
 * sin acceso, y con más SKUs de los que acepta una consulta.
 */

const stateOf = (query: string) => {
  const params = new URLSearchParams(query);
  return readServerTableState(digitalStockTable, (key) => params.get(key));
};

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

const orderLink = (variantIds: number[]) =>
  createElement(DigitalStockOrderLink, {
    variantIds,
    sucursalId: 4,
    preferredModule: "operations",
  });

test.describe("DigitalStockOrderLink", () => {
  test("sin acceso a ninguna pantalla de stock digital no se pinta", () => {
    expect(render(session(["R-WMS"]), orderLink([1, 2]))).toBe("");
  });

  test("mientras la sesión carga no se pinta", () => {
    expect(render(undefined, orderLink([1, 2]))).toBe("");
  });

  test("con acceso enlaza a la pantalla que puede abrir, con SKUs y sucursal", () => {
    const html = render(session(["R-CRM-PEDIDOS"]), orderLink([2, 1]));
    expect(html).toContain('href="/sales/digital-stock?variantes=1,2&amp;sucursal=4"');
    expect(html).toContain("Ver stock digital");
  });

  test("con más de 200 SKUs se pinta deshabilitado y lo explica", () => {
    const ids = Array.from({ length: 201 }, (_, i) => i + 1);
    const html = render(session(["R-MESACONTROL"]), orderLink(ids));
    expect(html).not.toContain("href=");
    expect(html).toContain("disabled");
    // El motivo es TEXTO visible ligado al botón, no un title (Firefox no lo
    // muestra en un botón deshabilitado).
    expect(html).not.toContain("title=");
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain("201 SKUs: el stock digital consulta hasta 200 a la vez.");
  });
});

test.describe("existencias por orden: enlace desde el pedido", () => {
  const user = (...permissions: string[]) =>
    ({ role: "user", permissions }) as never;
  const canOpenFor = (profile: never) => (path: string) => canAccessRoute(path, profile);

  test("con acceso a una sola pantalla, enlaza a esa aunque se prefiera la otra", () => {
    expect(pickDigitalStockRoute(canOpenFor(user("R-CRM")), "operations")).toBe(
      "/sales/digital-stock",
    );
    expect(pickDigitalStockRoute(canOpenFor(user("R-MESACONTROL")), "sales")).toBe(
      "/operations/digital-stock",
    );
  });

  test("con acceso a las dos, la del módulo de origen", () => {
    const both = canOpenFor({ role: "admin", permissions: [] } as never);
    expect(pickDigitalStockRoute(both, "sales")).toBe("/sales/digital-stock");
    expect(pickDigitalStockRoute(both, "operations")).toBe("/operations/digital-stock");
    expect(digitalStockModuleForOrigin("sales")).toBe("sales");
    expect(digitalStockModuleForOrigin("customers")).toBe("sales");
    expect(digitalStockModuleForOrigin("operations")).toBe("operations");
    expect(digitalStockModuleForOrigin(undefined)).toBe("operations");
  });

  test("sin acceso a ninguna pantalla no hay enlace", () => {
    expect(pickDigitalStockRoute(canOpenFor(user("R-WMS")), "operations")).toBeNull();
  });

  test("lleva los SKUs del pedido (sin muestras ni repetidos) y su sucursal", () => {
    expect(
      buildDigitalStockOrderLink({
        route: "/operations/digital-stock",
        variantIds: [30, null, 10, 30, undefined, 20],
        sucursalId: 4,
      }),
    ).toEqual({
      kind: "ok",
      href: "/operations/digital-stock?variantes=10,20,30&sucursal=4",
      count: 3,
    });
  });

  test("el enlace abre la pantalla con esos filtros, sin depender de la preselección", () => {
    const link = buildDigitalStockOrderLink({
      route: "/sales/digital-stock",
      variantIds: [5, 6],
      sucursalId: 9,
    });
    if (link.kind !== "ok") throw new Error("se esperaba un enlace");
    const query = link.href.split("?")[1];
    expect(stateOf(query).filters).toEqual({ variantes: [5, 6], sucursal: 9 });
    expect(
      resolveDigitalStockDefaultBranch({
        sucursal: stateOf(query).filters.sucursal,
        branchId: 1,
        isBranchLoading: false,
      }).applyId,
    ).toBeNull();
  });

  test("sin SKUs de catálogo no hay nada que consultar", () => {
    expect(
      buildDigitalStockOrderLink({ route: "/sales/digital-stock", variantIds: [null], sucursalId: 1 }),
    ).toEqual({ kind: "none" });
  });

  test("con más de 200 SKUs no se recorta: se avisa", () => {
    const ids = Array.from({ length: 201 }, (_, i) => i + 1);
    expect(
      buildDigitalStockOrderLink({ route: "/sales/digital-stock", variantIds: ids, sucursalId: 1 }),
    ).toEqual({ kind: "over-limit", count: 201 });
    expect(
      buildDigitalStockOrderLink({
        route: "/sales/digital-stock",
        variantIds: ids.slice(0, 200),
        sucursalId: 1,
      }).kind,
    ).toBe("ok");
  });
});

test.describe("Programar pedido: headerAction solo cuando hay enlace que pintar", () => {
  test("sin acceso, sin sucursal del pedido o sin SKUs de catálogo: nada (no se pasa headerAction)", () => {
    expect(orderDigitalStockLinkProps({ canSee: false, sucursalId: 1, variantIds: [5] })).toBeNull();
    expect(orderDigitalStockLinkProps({ canSee: true, sucursalId: undefined, variantIds: [5] })).toBeNull();
    expect(orderDigitalStockLinkProps({ canSee: true, sucursalId: 0, variantIds: [5] })).toBeNull();
    expect(orderDigitalStockLinkProps({ canSee: true, sucursalId: 1, variantIds: [null, null] })).toBeNull();
  });

  test("con acceso, sucursal y SKUs: las props del enlace (también con más de 200)", () => {
    expect(orderDigitalStockLinkProps({ canSee: true, sucursalId: 4, variantIds: [3, null, 1, 3] })).toEqual({
      variantIds: [1, 3],
      sucursalId: 4,
    });
    const ids = Array.from({ length: 201 }, (_, i) => i + 1);
    expect(orderDigitalStockLinkProps({ canSee: true, sucursalId: 4, variantIds: ids })?.variantIds).toHaveLength(201);
  });
});

test.describe("Ver stock digital como item de menú (EC-1079): la misma regla que el botón", () => {
  const ids201 = Array.from({ length: 201 }, (_, i) => i + 1);
  const resolve = (overrides: Partial<Parameters<typeof resolveDigitalStockOrderAction>[0]>) =>
    resolveDigitalStockOrderAction({
      isPending: false,
      canOpen: () => true,
      preferredModule: "operations",
      variantIds: [2, 1],
      sucursalId: 4,
      ...overrides,
    });

  test("mientras la sesión carga, sin acceso o sin SKUs de catálogo: no se ofrece", () => {
    expect(resolve({ isPending: true })).toBeNull();
    expect(resolve({ canOpen: () => false })).toBeNull();
    expect(resolve({ variantIds: [null] })).toBeNull();
  });

  test("con acceso: el enlace a la pantalla preferida", () => {
    expect(resolve({})).toEqual({
      kind: "ok",
      href: "/operations/digital-stock?variantes=1,2&sucursal=4",
    });
  });

  test("con más de 200 SKUs: deshabilitado con su motivo visible", () => {
    expect(resolve({ variantIds: ids201 })).toEqual({
      kind: "over-limit",
      count: 201,
      reason: "201 SKUs: el stock digital consulta hasta 200 a la vez.",
    });
  });
});
