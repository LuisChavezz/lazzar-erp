import { expect, test } from "@playwright/test";
import {
  DEFAULT_PRODUCTION_ORDER_BACK,
  productionOrderDetailHref,
  resolveProductionOrderBack,
} from "@/src/features/production-orders/constants/productionOrderDetailOrigins";
import {
  purchaseOrderDetailHref,
  resolvePurchaseOrderBack,
  type BackRouteAccess,
} from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";

/**
 * EC-1124: el folio de origen de Recepciones de WMS abre la OC o la OP con
 * `?from=receipts&lista=<vista>`, y su "Volver" regresa a esa vista. La vista
 * se valida con las definiciones de las tablas: lo desconocido se descarta.
 * Sin acceso a Recepciones se vuelve al listado propio; mientras la sesión
 * carga se conserva Recepciones.
 */

const LISTA = "tab=completas&co_page=2";
const allowed: BackRouteAccess = { isPending: false, canOpen: () => true };
const denied: BackRouteAccess = { isPending: false, canOpen: () => false };
// Mientras la sesión carga, `useRouteAccess().canOpen` responde `false`.
const pending: BackRouteAccess = { isPending: true, canOpen: () => false };

test.describe("OP: Volver a Recepciones", () => {
  test("la URL del detalle lleva el origen y la vista", () => {
    expect(productionOrderDetailHref(9, "receipts", { lista: LISTA })).toBe(
      `/manufacturing/production-orders/9?from=receipts&lista=${encodeURIComponent(LISTA)}`,
    );
    expect(productionOrderDetailHref(9, "receipts")).toBe("/manufacturing/production-orders/9?from=receipts");
  });

  test("regresa a Recepciones con la vista validada", () => {
    expect(resolveProductionOrderBack("receipts", { lista: LISTA }, allowed)).toEqual({
      href: `/wms/receipts?${LISTA}`,
      label: "Volver a Recepciones",
    });
    // Lo que las tablas no reconocen se descarta; sin vista, la ruta sola.
    expect(resolveProductionOrderBack("receipts", { lista: "x=1&tab=nope" }, allowed).href).toBe("/wms/receipts");
    expect(resolveProductionOrderBack("receipts", {}, allowed).href).toBe("/wms/receipts");
    expect(resolveProductionOrderBack("receipts", { lista: [LISTA, "tab=canceladas"] }, allowed).href).toBe(
      `/wms/receipts?${LISTA}`,
    );
  });

  test("sin acceso a Recepciones, o sin origen conocido, al listado de OP", () => {
    expect(resolveProductionOrderBack("receipts", { lista: LISTA }, denied)).toBe(DEFAULT_PRODUCTION_ORDER_BACK);
    expect(resolveProductionOrderBack(undefined, {}, allowed)).toBe(DEFAULT_PRODUCTION_ORDER_BACK);
    expect(resolveProductionOrderBack("constructor", {}, allowed)).toBe(DEFAULT_PRODUCTION_ORDER_BACK);
  });

  test("mientras la sesión carga, conserva Recepciones", () => {
    expect(resolveProductionOrderBack("receipts", { lista: LISTA }, pending)).toEqual({
      href: `/wms/receipts?${LISTA}`,
      label: "Volver a Recepciones",
    });
  });
});

test.describe("OC: Volver a Recepciones de WMS", () => {
  test("la URL del detalle lleva el origen y la vista", () => {
    expect(purchaseOrderDetailHref(7, "receipts", { listQuery: LISTA })).toBe(
      `/procurement/purchase-orders/7?from=receipts&lista=${encodeURIComponent(LISTA)}`,
    );
    expect(purchaseOrderDetailHref(7, "receipts", { listQuery: "" })).toBe(
      "/procurement/purchase-orders/7?from=receipts",
    );
  });

  test("regresa a /wms/receipts con la vista, no a Recepciones de Compras", () => {
    expect(resolvePurchaseOrderBack("receipts", { lista: LISTA }, allowed)).toEqual({
      href: `/wms/receipts?${LISTA}`,
      label: "Volver a Recepciones",
    });
    expect(resolvePurchaseOrderBack("receipts", { lista: "x=1" }, allowed).href).toBe("/wms/receipts");
    expect(resolvePurchaseOrderBack("purchase-order-receipts", {}, allowed).href).toBe(
      "/procurement/purchase-order-receipts",
    );
  });

  test("sin acceso a Recepciones vuelve al listado de OC; mientras carga, conserva Recepciones", () => {
    expect(resolvePurchaseOrderBack("receipts", { lista: LISTA }, denied)).toEqual({
      href: "/procurement/purchase-orders",
      label: "Volver a Órdenes de Compra",
    });
    expect(resolvePurchaseOrderBack("receipts", { lista: LISTA }, pending).href).toBe(`/wms/receipts?${LISTA}`);
    // Los demás orígenes no cambian: no dependen del acceso a Recepciones.
    expect(resolvePurchaseOrderBack("purchase-order-receipts", {}, denied).href).toBe(
      "/procurement/purchase-order-receipts",
    );
  });
});
