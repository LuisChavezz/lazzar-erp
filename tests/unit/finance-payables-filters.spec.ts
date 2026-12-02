import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { harness } from "./support/headerFilterHarness";
import {
  getColumns as getPaymentColumns,
  PAYMENT_HEADER_FILTERS,
} from "@/src/features/payments/components/PaymentColumns";
import { METODO_PAGO_OPTIONS } from "@/src/features/payments/constants/paymentStatus";
import type { Pago } from "@/src/features/payments/interfaces/payment.interface";

/**
 * Pruebas unitarias de EC-675 sobre los pagos (las de CxP están en
 * `cxp-list-filters.spec.ts` y las de facturas de proveedor, en
 * `supplier-invoice-list-filters.spec.ts`): las opciones y
 * fichas de cada filtro de encabezado. Se leen el `filterFn`, el accessor y las
 * props del `FilterHeader`, sin renderizar nada.
 */

const labels = (options: { label: string }[]) => options.map((o) => o.label);

test.describe("pagos", () => {
  const rows = [
    { id: 1, estatus: "Aplicado", metodo_pago: "Cheque", proveedor: 8, proveedor_nombre: "ACME", cuenta_bancaria: 4, cuenta_bancaria_alias: null, fecha_pago: "2026-10-01", pago_detalles: [] },
    { id: 2, estatus: "Cancelado", metodo_pago: "Transferencia", proveedor: 8, proveedor_nombre: "ACME", cuenta_bancaria: 3, cuenta_bancaria_alias: "OPERACIÓN", fecha_pago: "2026-10-02", pago_detalles: [] },
    { id: 3, estatus: "Aplicado", metodo_pago: "Cheque", proveedor: 8, proveedor_nombre: "ACME", cuenta_bancaria: 5, cuenta_bancaria_alias: "OPERACIÓN", fecha_pago: "2026-10-03", pago_detalles: [] },
  ] as unknown as Pago[];
  const t = harness<Pago>(
    withHeaderFilters(getPaymentColumns() as ColumnDef<Pago, unknown>[], rows, PAYMENT_HEADER_FILTERS),
    rows,
  );

  test("la primera columna filtra por `estatus`, con el catálogo completo y ficha Estatus", () => {
    expect(labels(t.options("fecha_pago"))).toEqual(["Todos", "Borrador", "Aplicado", "Cancelado"]);
    expect(t.column("fecha_pago").meta?.filterLabel).toBe("Estatus");
    expect(t.matching("fecha_pago", "Cancelado").map((r) => r.id)).toEqual([2]);
  });

  test("el proveedor y el `#id` no llevan filtro: el proveedor es del servidor (barra)", () => {
    expect(t.column("proveedor_nombre").meta?.headerFilter).toBeUndefined();
    expect(t.column("id").meta?.headerFilter).toBeUndefined();
  });

  test("el método ofrece la MISMA lista que el alta, en su orden, aunque ninguna fila la use", () => {
    expect(labels(t.options("metodo_pago"))).toEqual(["Todos", ...METODO_PAGO_OPTIONS.map((o) => o.label)]);
    expect(t.column("metodo_pago").meta?.filterLabel).toBe("Método de pago");
  });

  test("la cuenta bancaria compara contra el FK: una opción por cuenta, aunque compartan alias", () => {
    const options = t.options("cuenta_bancaria_alias");
    expect(options.map((o) => [o.value, o.label])).toEqual([
      [undefined, "Todos"],
      ["4", "Cuenta #4"],
      ["3", "OPERACIÓN"],
      ["5", "OPERACIÓN"],
    ]);
    expect(labels(options)).not.toContain("Sin cuenta");
    expect(t.matching("cuenta_bancaria_alias", "5").map((r) => r.id)).toEqual([3]);
  });

  test("una cuenta sin alias: `Cuenta #N` solo en la opción; la celda y la búsqueda quedan vacías («—»)", () => {
    expect(t.cellText("cuenta_bancaria_alias", rows[0])).toBe("");
    expect(labels(t.options("cuenta_bancaria_alias"))).toContain("Cuenta #4");
  });
});
