import { expect, test } from "@playwright/test";
import {
  showsSupplierReturnLineAmounts,
  showsSupplierReturnTotal,
  supplierReturnAmountText,
} from "@/src/features/supplier-returns/utils/supplierReturnAmounts";
import {
  supplierReturnColumns,
  supplierReturnColumnsWithoutAmounts,
} from "@/src/features/supplier-returns/components/SupplierReturnColumns";
import {
  supplierReturnsTable,
  supplierReturnsTableWithoutAmounts,
} from "@/src/features/supplier-returns/hooks/useSupplierReturnsTable";
import { readServerTableState } from "@/src/utils/serverTableParams";
import { showsUltimoCosto } from "@/src/features/purchase-needs/utils/normalizeNeedGroup";

/**
 * EC-1087: devoluciones a proveedor y "Último costo" de Necesidades muestran
 * importes solo con permiso de importes de compras Y con la llave en la
 * respuesta. Sin permiso: bloques ocultos, celdas "—" y sin ordenar por total.
 * Sin la llave (cuando el backend las quite): nunca "$0.00".
 */

test.describe("importes de una devolución", () => {
  test("con permiso y con importe: el monto en MXN", () => {
    expect(supplierReturnAmountText(true, "1376.50")).toBe("$1,376.50");
  });

  test("sin permiso: '—' aunque la respuesta traiga el importe", () => {
    expect(supplierReturnAmountText(false, "1376.50")).toBe("—");
    expect(showsSupplierReturnTotal(false, { total: "1376.50" })).toBe(false);
    expect(showsSupplierReturnLineAmounts(false, [{ costo_unitario: "1.00", importe: "1.00" }])).toBe(false);
  });

  test("sin la llave o vacía: '—' y bloques ocultos, nunca $0.00", () => {
    expect(supplierReturnAmountText(true, undefined)).toBe("—");
    expect(supplierReturnAmountText(true, null)).toBe("—");
    expect(supplierReturnAmountText(true, "")).toBe("—");
    expect(showsSupplierReturnTotal(true, {})).toBe(false);
    expect(showsSupplierReturnLineAmounts(true, [{}, { costo_unitario: null }])).toBe(false);
  });

  test("con permiso y algún renglón con importe: se muestran", () => {
    expect(showsSupplierReturnTotal(true, { total: "0.00" })).toBe(true);
    expect(showsSupplierReturnLineAmounts(true, [{}, { importe: "4.00" }])).toBe(true);
  });
});

test.describe("listado de devoluciones", () => {
  const headers = (columns: typeof supplierReturnColumns) =>
    columns.map((column) => ("accessorKey" in column ? column.accessorKey : column.id));

  test("sin permiso no existe la columna del total; el resto, igual", () => {
    expect(headers(supplierReturnColumns)).toContain("total");
    expect(headers(supplierReturnColumnsWithoutAmounts)).not.toContain("total");
    expect(supplierReturnColumnsWithoutAmounts).toHaveLength(supplierReturnColumns.length - 1);
  });

  test("sin permiso un ?ordering=total de la URL se ignora y no se manda", () => {
    const url = new URLSearchParams("ordering=-total");
    const read = (definition: typeof supplierReturnsTable) =>
      readServerTableState(definition, (key) => url.get(key)).ordering;
    expect(read(supplierReturnsTable)).toBe("-total");
    expect(read(supplierReturnsTableWithoutAmounts)).not.toBe("-total");
  });
});

test.describe("Necesidades: último costo", () => {
  test("solo con permiso y con la llave; null (nunca comprado) sí se muestra", () => {
    expect(showsUltimoCosto(true, { ultimoCosto: 12.5 })).toBe(true);
    expect(showsUltimoCosto(true, { ultimoCosto: null })).toBe(true);
    expect(showsUltimoCosto(true, { ultimoCosto: undefined })).toBe(false);
    expect(showsUltimoCosto(false, { ultimoCosto: 12.5 })).toBe(false);
  });
});
