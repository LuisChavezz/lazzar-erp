import { expect, test } from "@playwright/test";
import {
  formatUltimoCosto,
  normalizeNeedGroup,
  type RawNeedGroup,
} from "@/src/features/purchase-needs/utils/normalizeNeedGroup";

/** EC-1088: "Último costo" va en la moneda de la OC de la que sale, nunca MXN fijo. */
test.describe("formatUltimoCosto", () => {
  // `Intl` separa el código del monto con un espacio duro; se compara sin él.
  const plano = (s: string) => s.replace(/\s/g, " ");

  test("USD: el monto en dólares, con su código", () => {
    expect(plano(formatUltimoCosto({ ultimoCosto: 3.25, ultimoCostoMoneda: "USD" }))).toBe("USD 3.25");
  });

  test("MXN: el monto en pesos", () => {
    expect(formatUltimoCosto({ ultimoCosto: 120, ultimoCostoMoneda: "MXN" })).toBe("$120.00");
  });

  test("sin costo: '—', como el resto de los importes que faltan", () => {
    expect(formatUltimoCosto({ ultimoCosto: null, ultimoCostoMoneda: null })).toBe("—");
    expect(formatUltimoCosto({ ultimoCosto: undefined, ultimoCostoMoneda: null })).toBe("—");
  });

  test("con costo y sin moneda conocida, sin símbolo (no asume pesos)", () => {
    expect(formatUltimoCosto({ ultimoCosto: 1.8, ultimoCostoMoneda: null })).toBe("1.80");
  });
});

test("normalizeNeedGroup lleva la moneda del último costo", () => {
  const raw = (extra: Partial<RawNeedGroup>): RawNeedGroup => ({
    material: 1,
    material_nombre: "Hilo",
    material_codigo: null,
    unidad: null,
    sucursal: 2,
    total_requerido: 5,
    pedidos: 1,
    fecha_mas_urgente: null,
    existencia: null,
    en_transito: null,
    proveedor_habitual: null,
    necesidades: [],
    ...extra,
  });
  expect(normalizeNeedGroup(raw({ ultimo_costo: 3.25, ultimo_costo_moneda: "USD" })).ultimoCostoMoneda).toBe("USD");
  expect(normalizeNeedGroup(raw({ ultimo_costo: null, ultimo_costo_moneda: null })).ultimoCostoMoneda).toBeNull();
  expect(normalizeNeedGroup(raw({})).ultimoCostoMoneda).toBeNull();
});
