import { expect, test } from "@playwright/test";
import { LinePriceInput } from "@/src/features/purchase-orders/components/PurchaseOrderLineRow";
import { formatInCurrency } from "@/src/utils/currencyTotals";
import { formatMxn } from "@/src/utils/formatCurrency";
import {
  formatKpiCurrencyAmount,
  formatKpiSignedCurrencyAmount,
  formatKpiTaggedCurrencyAmount,
} from "@/src/utils/kpiFormat";
import { centsToMoney } from "@/src/utils/moneyCents";
import { formatMoneyOrDash } from "@/src/features/payroll/components/PayrollColumns";

/**
 * Pruebas unitarias de EC-606 sobre cómo se muestra el dinero fuera de los
 * helpers base: nómina (MXN explícito), el prefijo del precio de renglón de OC
 * (`LinePriceInput`, antes `PriceInput`) y los 2
 * decimales fijos de los indicadores. Sin navegador ni sesión.
 */

// Intl separa símbolo e importe con espacios no separables según la moneda.
const plain = (text: string) => text.replace(/[  ]/g, " ");

test.describe("importes de nómina en pesos", () => {
  test("centavos a pesos con formatMxn, también negativos", () => {
    expect(plain(formatMxn(centsToMoney(123450)))).toBe("$1,234.50");
    expect(plain(formatMxn(centsToMoney(-8050)))).toBe("-$80.50");
    expect(plain(formatMxn(centsToMoney(0)))).toBe("$0.00");
  });

  test("importe de la API: \"—\" si falta, está vacío o no es un decimal", () => {
    expect(plain(formatMoneyOrDash("15000.50"))).toBe("$15,000.50");
    expect(plain(formatMoneyOrDash("-80.5"))).toBe("-$80.50");
    for (const value of [null, undefined, "", "abc", "1,000.00"]) {
      expect(formatMoneyOrDash(value)).toBe("—");
    }
  });
});

test.describe("prefijo del precio de renglón de OC", () => {
  // El runner de Playwright reescribe el JSX de los `.tsx` importados, así que
  // no se puede renderizar con react-dom: se lee el `leading` que el componente
  // le pasa a su `MoneyInput` (lo que `FormInput` pinta como prefijo).
  type Element = { props: { children: { props: { leading?: unknown } } } };
  const prefixOf = (monedaCodigo: string | null) =>
    (LinePriceInput({ value: "12.50", onChange: () => {}, monedaCodigo, label: "Precio" }) as unknown as Element)
      .props.children.props.leading;

  test("con moneda muestra su código como prefijo", () => {
    expect(prefixOf("USD")).toBe("USD");
  });

  test("sin moneda no lleva prefijo (nunca un \"$\")", () => {
    expect(prefixOf(null)).toBeUndefined();
  });
});

test.describe("indicadores con 2 decimales fijos", () => {
  // El backend manda los importes con 2 decimales: una moneda cuyos decimales
  // ISO no son 2 (JPY 0, KWD 3) no se redondea ni se alarga.
  test("formatKpi* y formatInCurrency usan 2 decimales en cualquier moneda", () => {
    expect(plain(formatKpiCurrencyAmount(1234.5, "JPY"))).toBe("¥1,234.50");
    expect(plain(formatKpiSignedCurrencyAmount(-3, "KWD"))).toBe("-KWD 3.00");
    expect(plain(formatKpiTaggedCurrencyAmount(1234.5, "JPY"))).toBe("¥1,234.50");
    expect(plain(formatInCurrency(1234.5, "JPY"))).toBe("JPY 1,234.50");
    expect(plain(formatKpiCurrencyAmount("1234.5", "USD"))).toBe("$1,234.50");
  });
});
