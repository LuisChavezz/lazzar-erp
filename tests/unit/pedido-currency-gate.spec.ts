import { expect, test } from "@playwright/test";
import {
  canonicalServerTableQuery,
  readServerTableState,
  toServerTableCriteria,
  type ServerTableDefinition,
} from "@/src/utils/serverTableParams";
import {
  AMOUNT_SORT_DISABLED_HINT,
  currencyGatedTable,
  definitionForAmounts,
  dropAmountsWithoutCurrency,
  hasCurrencySelected,
  mesaPedidosTable,
  procurementPedidosTable,
  salesPedidosTable,
  toPedidoListApiParams,
} from "@/src/features/orders/utils/pedidoListParams";
import { scheduledParcialidadesTable } from "@/src/features/operations/utils/scheduledParcialidadesParams";
import { formatOrderAmountWithCurrencyOrDash } from "@/src/features/orders/utils/orderAmountFormat";

/**
 * EC-1145: el rango y el orden por importe exigen una moneda (por id) en Mesa ›
 * Pedidos, Compras › Pedidos y Pedidos programados. Mis pedidos no cambia.
 */

const LISTS: { name: string; definition: ServerTableDefinition; range: string; field: string }[] = [
  { name: "Mesa", definition: mesaPedidosTable, range: "rango_subtotal", field: "subtotal" },
  { name: "Compras", definition: procurementPedidosTable, range: "rango_gran_total", field: "gran_total" },
  { name: "Programados", definition: scheduledParcialidadesTable, range: "rango_subtotal", field: "subtotal" },
];

const criteriaOf = (definition: ServerTableDefinition, query: string) => {
  const url = new URLSearchParams(query);
  return toServerTableCriteria(definition, readServerTableState(definition, (key) => url.get(key)));
};

/** La URL que queda tras la limpieza, o la misma si aún no toca limpiar. */
const cleaned = (definition: ServerTableDefinition, flag: boolean | undefined, query: string) => {
  const url = new URLSearchParams(query);
  const gate = currencyGatedTable(definition, flag, url.get("moneda"));
  if (!gate.canonicalUrl) return url.toString();
  return canonicalServerTableQuery(gate.definition, url, gate.canonicalUrl.foreignKeys).toString();
};

test("hasCurrencySelected: solo un id entero positivo", () => {
  for (const valid of ["1", "27", 3]) expect(hasCurrencySelected(valid)).toBe(true);
  for (const invalid of [null, undefined, "", "0", "-1", "1.5", "MXN", "1,2", "sin_moneda"]) {
    expect(hasCurrencySelected(invalid), String(invalid)).toBe(false);
  }
});

for (const { name, definition, range, field } of LISTS) {
  test.describe(name, () => {
    const amounts = `${range}=mas-100k&ordering=-${field}`;

    test("con moneda rigen el rango y el orden, y la URL se conserva", () => {
      const query = `${amounts}&moneda=3`;
      const gate = currencyGatedTable(definition, true, "3");
      expect(gate.definition).toBe(definition);
      expect(criteriaOf(gate.definition, query)).toMatchObject({ moneda: "3", [range]: "mas-100k" });
      expect(criteriaOf(gate.definition, query).ordering.split(",")[0]).toBe(`-${field}`);
      const url = new URLSearchParams(cleaned(definition, true, query));
      expect(Object.fromEntries(url)).toEqual({ moneda: "3", [range]: "mas-100k", ordering: `-${field}` });
    });

    for (const moneda of ["", "&moneda=abc", "&moneda=1.5", "&moneda=0"]) {
      test(`sin moneda válida (${moneda || "ausente"}) se quitan de la consulta y de la URL`, () => {
        const query = `from=x&cliente=7&${amounts}${moneda}`;
        const raw = new URLSearchParams(query).get("moneda");
        const gate = currencyGatedTable(definition, true, raw);
        const criteria = criteriaOf(gate.definition, query);
        expect(criteria).not.toHaveProperty(range);
        expect(criteria).not.toHaveProperty("moneda");
        expect(criteria.ordering.split(",")[0]).toBe("-created_at");
        expect(cleaned(definition, true, query)).toBe("from=x&cliente=7");
      });
    }

    test("el orden deshabilitado lleva su motivo; los demás campos no cambian", () => {
      const { ordering } = currencyGatedTable(definition, true, null).definition;
      expect(ordering?.disabledReasons).toEqual({ [field]: AMOUNT_SORT_DISABLED_HINT });
      expect(ordering?.fields).toEqual(definition.ordering?.fields.filter((item) => item !== field));
      expect(definition.ordering?.disabledReasons).toBeUndefined();
    });

    test("sin saber el permiso no se envían importes ni se toca la URL", () => {
      const query = `${amounts}&moneda=3`;
      const criteria = criteriaOf(currencyGatedTable(definition, undefined, "3").definition, query);
      expect(criteria).not.toHaveProperty(range);
      expect(criteria.ordering.split(",")[0]).toBe("-created_at");
      expect(criteria.moneda).toBe("3");
      expect(cleaned(definition, undefined, query)).toBe(new URLSearchParams(query).toString());
    });

    test("sin permiso la moneda sigue filtrando y los importes se limpian", () => {
      const query = `${amounts}&moneda=3`;
      expect(criteriaOf(currencyGatedTable(definition, false, "3").definition, query).moneda).toBe("3");
      expect(cleaned(definition, false, query)).toBe("moneda=3");
    });

    test("misma referencia en cada llamada", () => {
      expect(currencyGatedTable(definition, true, null).definition).toBe(
        currencyGatedTable(definition, true, "abc").definition,
      );
    });
  });
}

test.describe("dropAmountsWithoutCurrency", () => {
  test("sin moneda válida quita rango, orden por importe y la propia moneda", () => {
    const extras: Record<string, string>[] = [{}, { moneda: "MXN" }];
    for (const extra of extras) {
      expect(
        dropAmountsWithoutCurrency({ q: "x", rango_subtotal: "mas-100k", ordering: "-subtotal,-id", limit: 20, ...extra }),
      ).toEqual({ q: "x", limit: 20 });
    }
    expect(dropAmountsWithoutCurrency({ rango_piezas: "1-50", ordering: "piezas,-id" })).toEqual({
      rango_piezas: "1-50",
      ordering: "piezas,-id",
    });
  });

  test("con moneda no cambia nada y el backend la recibe", () => {
    const params = { rango_gran_total: "mas-100k", ordering: "-gran_total,-id", moneda: "3" };
    expect(toPedidoListApiParams(dropAmountsWithoutCurrency(params))).toEqual({
      gran_total_min: "100000",
      ordering: "-gran_total,-id",
      moneda: "3",
    });
  });
});

test("Mis pedidos ordena por importe sin moneda y no conoce el filtro", () => {
  expect(Object.keys(salesPedidosTable.filters)).not.toContain("moneda");
  const definition = definitionForAmounts(salesPedidosTable, true);
  expect(definition).toBe(salesPedidosTable);
  expect(toPedidoListApiParams(criteriaOf(definition, "ordering=-subtotal&moneda=3"))).toEqual({
    ordering: "-subtotal,-id",
  });
});

test("importe con el código de la fila; «—» sin importe y sin símbolo sin código", () => {
  const text = (value: string | undefined, codigo: string | null) =>
    formatOrderAmountWithCurrencyOrDash(value, codigo).replace(/\s/g, " ");
  expect(text("878", "MXN")).toBe("MXN 878.00");
  expect(text("1234.5", "USD")).toBe("USD 1,234.50");
  expect(text("878", null)).toBe("878.00");
  expect(text(undefined, "MXN")).toBe("—");
});
