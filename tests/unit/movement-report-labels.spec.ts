import { expect, test } from "@playwright/test";
import {
  MOVEMENT_LEDGER_DOCUMENTO_LABELS,
  labelOrCode,
} from "@/src/features/reports/constants/movementLedgerLabels";
import {
  DOCUMENTARY_MOVEMENT_TITLE,
  isDocumentaryReturnMovement,
  zeroQuantityDisplay,
} from "@/src/features/reports/constants/movementOrigin";
import { MOVEMENT_LEDGER_HEADER_FILTERS } from "@/src/features/reports/components/MovementLedgerColumns";

/**
 * Kardex y reporte por periodo tras nucleo-erp#1866 (EC-1100): la devolución a
 * proveedor tiene su propio documento en el Kardex y, en el reporte, sus filas
 * en 0 son documentales. Corren con `npm run test:unit`, sin red.
 */

test.describe("Kardex: documento DEVOLUCION_PROVEEDOR", () => {
  test("tiene etiqueta y no sale el código crudo", () => {
    expect(labelOrCode(MOVEMENT_LEDGER_DOCUMENTO_LABELS, "DEVOLUCION_PROVEEDOR")).toBe("Devolución a proveedor");
  });

  test("el filtro de documento del encabezado lo ofrece", () => {
    const spec = MOVEMENT_LEDGER_HEADER_FILTERS.documento;
    expect(spec?.type).toBe("options");
    const options = spec?.type === "options" ? spec.options : [];
    expect(options).toContainEqual({ value: "DEVOLUCION_PROVEEDOR", label: "Devolución a proveedor" });
  });
});

test.describe("Reporte por periodo: devolución documental", () => {
  test("DEVOLUCION en 0 es documental", () => {
    expect(isDocumentaryReturnMovement("DEVOLUCION", 0)).toBe(true);
  });

  test("la reversa de Calidad (DEVOLUCION con signo) no lo es", () => {
    expect(isDocumentaryReturnMovement("DEVOLUCION", -5)).toBe(false);
    expect(isDocumentaryReturnMovement("DEVOLUCION", 3)).toBe(false);
  });

  test("otro origen en 0 no lo es", () => {
    expect(isDocumentaryReturnMovement("RECEPCION", 0)).toBe(false);
    expect(isDocumentaryReturnMovement("TRANSFERENCIA", 0)).toBe(false);
    expect(isDocumentaryReturnMovement(null, 0)).toBe(false);
    expect(isDocumentaryReturnMovement(undefined, 0)).toBe(false);
  });
});

test.describe("Reporte por periodo: cómo se pinta una fila en 0", () => {
  test("transferencia en 0: conserva su color y su title", () => {
    expect(zeroQuantityDisplay({ tipo_movimiento: "TRANSFERENCIA", origen_tipo: "TRANSFERENCIA" }, 0)).toEqual({
      kind: "transfer",
      tone: "text-blue-700 dark:text-blue-400",
      title: "Transferencia entre almacenes: no cambia el inventario total",
    });
  });

  test("devolución documental: slate y el title documental", () => {
    for (const tipo of ["SALIDA", "ENTRADA"]) {
      expect(zeroQuantityDisplay({ tipo_movimiento: tipo, origen_tipo: "DEVOLUCION" }, 0)).toEqual({
        kind: "documentary",
        tone: "text-slate-500 dark:text-slate-400",
        title: DOCUMENTARY_MOVEMENT_TITLE,
      });
    }
  });

  test("reversa de Calidad con cantidad: va con su signo", () => {
    expect(zeroQuantityDisplay({ tipo_movimiento: "SALIDA", origen_tipo: "DEVOLUCION" }, -4)).toBeNull();
  });

  test("transferencia con almacén filtrado: va con su signo", () => {
    expect(zeroQuantityDisplay({ tipo_movimiento: "TRANSFERENCIA", origen_tipo: "TRANSFERENCIA" }, 2)).toBeNull();
  });
});
