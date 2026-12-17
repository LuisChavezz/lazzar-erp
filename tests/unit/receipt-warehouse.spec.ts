import { expect, test } from "@playwright/test";
import {
  finishedGoodsWarehouse,
  productionOrderWarehouseRule,
  PRODUCTION_WAREHOUSE_REASON,
  purchaseOrderWarehouseRule,
  PURCHASE_PT_WAREHOUSE_MISSING_MESSAGE,
  PURCHASE_PT_WAREHOUSE_REASON,
  ruleInitialWarehouseId,
} from "../../src/features/receipts/utils/receiptWarehouse";

/**
 * EC-1124: el almacén PRODUCTO TERMINADO se reconoce por `es_producto_terminado`
 * del onboarding (el `ALM-00` de la sucursal, EC-1123), nunca por id, nombre ni
 * `tipo_almacen`.
 */

// Almacenes ya acotados a la sucursal de la orden (`almacenesDeSucursal`).
const telas = { id_almacen: 7, es_producto_terminado: false };
const apartados = { id_almacen: 1, es_producto_terminado: false }; // id 1 y tipo PT, no es el ALM-00
const alm00 = { id_almacen: 42, es_producto_terminado: true };

test.describe("almacén destino de una recepción (EC-1124)", () => {
  test("el PRODUCTO TERMINADO sale de es_producto_terminado, no del id", () => {
    expect(finishedGoodsWarehouse([apartados, telas, alm00])).toBe(alm00);
    expect(finishedGoodsWarehouse([apartados, telas])).toBeNull();
    expect(finishedGoodsWarehouse([])).toBeNull();
  });

  test("OC PT: fijo en el ALM-00 aunque la OC traiga otro almacén", () => {
    const rule = purchaseOrderWarehouseRule({ tipo_compra: "PT", almacen_id: telas.id_almacen }, [telas, alm00]);
    expect(rule).toEqual({ kind: "fixed", warehouseId: 42, reason: PURCHASE_PT_WAREHOUSE_REASON });
    expect(ruleInitialWarehouseId(rule)).toBe(42);
    expect(purchaseOrderWarehouseRule({ tipo_compra: "PT", almacen_id: null }, [telas, alm00])).toMatchObject({
      kind: "fixed",
      warehouseId: 42,
    });
  });

  test("OC PT en una sucursal sin ALM-00: no se puede recibir y lo dice", () => {
    const rule = purchaseOrderWarehouseRule({ tipo_compra: "PT", almacen_id: telas.id_almacen }, [apartados, telas]);
    expect(rule).toEqual({ kind: "unavailable", message: PURCHASE_PT_WAREHOUSE_MISSING_MESSAGE });
    expect(ruleInitialWarehouseId(rule)).toBe(0);
  });

  test("OC MP: propone su almacén si está entre los ofrecidos, y se elige", () => {
    expect(purchaseOrderWarehouseRule({ tipo_compra: "MP", almacen_id: 7 }, [telas, alm00])).toEqual({
      kind: "choose",
      initialId: 7,
    });
    expect(purchaseOrderWarehouseRule({ tipo_compra: "MP", almacen_id: 99 }, [telas, alm00])).toEqual({
      kind: "choose",
      initialId: 0,
    });
  });

  test("OP: fijo en el ALM-00; sin él, se elige como antes", () => {
    expect(productionOrderWarehouseRule([telas, alm00])).toEqual({
      kind: "fixed",
      warehouseId: 42,
      reason: PRODUCTION_WAREHOUSE_REASON,
    });
    expect(productionOrderWarehouseRule([apartados, telas])).toEqual({ kind: "choose", initialId: 0 });
  });
});
