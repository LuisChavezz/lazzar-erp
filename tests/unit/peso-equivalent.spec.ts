import { expect, test } from "@playwright/test";
import { pesoEquivalent } from "@/src/utils/pesoEquivalent";

/** EC-1136: misma regla que `a_mxn` del backend (importe × tasa, centavos, HALF_UP). */

test("multiplica y redondea a centavos", () => {
  expect(pesoEquivalent("580.00", "18.250000")).toBe("10585.00");
  expect(pesoEquivalent("100.00", "18.123456")).toBe("1812.35");
  expect(pesoEquivalent("0.00", "18.250000")).toBe("0.00");
});

test("el medio centavo sube; por debajo, baja", () => {
  expect(pesoEquivalent("0.01", "0.500000")).toBe("0.01");
  expect(pesoEquivalent("0.01", "0.499999")).toBe("0.00");
  // HALF_EVEN daría 0.02; en punto flotante, 1.005 × 1 da 1.00.
  expect(pesoEquivalent("0.01", "2.500000")).toBe("0.03");
  expect(pesoEquivalent("1.00", "1.005")).toBe("1.01");
  expect(pesoEquivalent("-0.01", "2.500000")).toBe("-0.03");
  expect(pesoEquivalent("-0.01", "0.100000")).toBe("0.00");
});

test("no pierde dígitos con importes que no caben en un number", () => {
  expect(pesoEquivalent("9999999999999999.99", "1.000000")).toBe("9999999999999999.99");
  expect(pesoEquivalent("9007199254740993.01", "2.000000")).toBe("18014398509481986.02");
});

test("acepta valores sin decimales", () => {
  expect(pesoEquivalent("100", "18")).toBe("1800.00");
  expect(pesoEquivalent("100", "18.5")).toBe("1850.00");
});

test("sin importe o sin tipo de cambio no hay equivalente", () => {
  expect(pesoEquivalent("100.00", null)).toBeNull();
  expect(pesoEquivalent(null, "18.25")).toBeNull();
  expect(pesoEquivalent("", "18.25")).toBeNull();
  expect(pesoEquivalent("abc", "18.25")).toBeNull();
});
