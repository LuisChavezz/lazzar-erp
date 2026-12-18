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

test("normalizeNeedGroup lleva la moneda del último costo", () => {
  expect(normalizeNeedGroup(raw({ ultimo_costo: 3.25, ultimo_costo_moneda: "USD" })).ultimoCostoMoneda).toBe("USD");
  expect(normalizeNeedGroup(raw({ ultimo_costo: null, ultimo_costo_moneda: null })).ultimoCostoMoneda).toBeNull();
  expect(normalizeNeedGroup(raw({})).ultimoCostoMoneda).toBeNull();
});

test("dos variantes del mismo material y sucursal: llaves distintas, cada una con su SKU", () => {
  const a = normalizeNeedGroup(raw({ variante: 501, sku: "PL1093CH", ultimo_costo: 3, ultimo_costo_moneda: "USD" }));
  const b = normalizeNeedGroup(raw({ variante: 502, sku: "PL1093M", ultimo_costo: 50, ultimo_costo_moneda: "MXN" }));
  const bom = normalizeNeedGroup(raw({ variante: null, sku: null }));
  expect(new Set([a.key, b.key, bom.key]).size).toBe(3);
  expect([a.sku, b.sku, bom.sku]).toEqual(["PL1093CH", "PL1093M", null]);

  // "Ver N" abre por llave (un Set, como `toggleOpen`): abrir una no abre la otra.
  const open = new Set<string>([a.key]);
  expect(open.has(a.key)).toBe(true);
  expect(open.has(b.key)).toBe(false);
});

test("el SKU que repite el código del material no se muestra; el de resurtido sí (EC-1151)", () => {
  const negro = normalizeNeedGroup(
    raw({ variante: 700, sku: "1SF00-NEG", material_codigo: "1SF00-NEG", material_nombre: "SHIFON - NEGRO" }),
  );
  const gris = normalizeNeedGroup(
    raw({ variante: 701, sku: "1SF00-GRI", material_codigo: "1SF00-GRI", material_nombre: "SHIFON - GRIS" }),
  );
  const sinColor = normalizeNeedGroup(raw({ variante: null, sku: null, material_codigo: "1SF00", material_nombre: "SHIFON" }));
  expect([negro.sku, gris.sku, sinColor.sku]).toEqual([null, null, null]);
  expect(new Set([negro.key, gris.key, sinColor.key]).size).toBe(3);
  // Resurtido: el código es el del producto y el SKU dice cuál variante.
  expect(normalizeNeedGroup(raw({ variante: 501, sku: "PL1093CH", material_codigo: "PL1093" })).sku).toBe("PL1093CH");
  // Color cuyo código Proscai no es su SKU: son dos datos distintos.
  expect(normalizeNeedGroup(raw({ variante: 702, sku: "MP-9", material_codigo: "1SF00-AZU" })).sku).toBe("MP-9");
});
