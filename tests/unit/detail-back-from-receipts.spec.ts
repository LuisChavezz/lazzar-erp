import { expect, test } from "@playwright/test";
import {
  DEFAULT_PRODUCTION_ORDER_BACK,
  productionOrderDetailHref,
  resolveProductionOrderBack,
} from "@/src/features/production-orders/constants/productionOrderDetailOrigins";
import {
  purchaseOrderDetailHref,
  resolvePurchaseOrderBack,
} from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";

/**
 * EC-1124: el folio de origen de Recepciones de WMS abre la OC o la OP con
 * `?from=receipts&lista=<vista>`, y su "Volver" regresa a esa vista. La vista
 * se valida con las definiciones de las tablas: lo desconocido se descarta.
 */

const LISTA = "tab=completas&co_page=2";
const all = () => true;

test.describe("OP: Volver a Recepciones", () => {
  test("la URL del detalle lleva el origen y la vista", () => {
    expect(productionOrderDetailHref(9, "receipts", { lista: LISTA })).toBe(
      `/manufacturing/production-orders/9?from=receipts&lista=${encodeURIComponent(LISTA)}`,
    );
    expect(productionOrderDetailHref(9, "receipts")).toBe("/manufacturing/production-orders/9?from=receipts");
  });

  test("regresa a Recepciones con la vista validada", () => {
    expect(resolveProductionOrderBack("receipts", { lista: LISTA }, all)).toEqual({
      href: `/wms/receipts?${LISTA}`,
      label: "Volver a Recepciones",
    });
    // Lo que las tablas no reconocen se descarta; sin vista, la ruta sola.
    expect(resolveProductionOrderBack("receipts", { lista: "x=1&tab=nope" }, all).href).toBe("/wms/receipts");
    expect(resolveProductionOrderBack("receipts", {}, all).href).toBe("/wms/receipts");
    expect(resolveProductionOrderBack("receipts", { lista: [LISTA, "tab=canceladas"] }, all).href).toBe(
      `/wms/receipts?${LISTA}`,
    );
  });

  test("sin acceso a Recepciones, o sin origen conocido, al listado de OP", () => {
    expect(resolveProductionOrderBack("receipts", { lista: LISTA }, () => false)).toBe(DEFAULT_PRODUCTION_ORDER_BACK);
    expect(resolveProductionOrderBack(undefined, {}, all)).toBe(DEFAULT_PRODUCTION_ORDER_BACK);
    expect(resolveProductionOrderBack("constructor", {}, all)).toBe(DEFAULT_PRODUCTION_ORDER_BACK);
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
    expect(resolvePurchaseOrderBack("receipts", { lista: LISTA })).toEqual({
      href: `/wms/receipts?${LISTA}`,
      label: "Volver a Recepciones",
    });
    expect(resolvePurchaseOrderBack("receipts", { lista: "x=1" }).href).toBe("/wms/receipts");
    expect(resolvePurchaseOrderBack("purchase-order-receipts").href).toBe("/procurement/purchase-order-receipts");
  });
});
