import { expect, test } from "@playwright/test";
import { AxiosError, AxiosHeaders, type AxiosResponse } from "axios";
import { buildSampleSkuOnboardingSchema } from "@/src/features/special-orders/schemas/sample-sku-onboarding.schema";
import { parseSampleSkuOnboardingError } from "@/src/features/special-orders/utils/parseSampleSkuOnboardingError";
import {
  appliesToNoTalla,
  buildSampleMaterialPayload,
  isAdjustedTalla,
  materialConsumptionTotal,
  tallaConsumption,
  tallasWithoutMaterials,
  tallasWithoutMaterialsMessage,
  totalPieces,
} from "@/src/features/special-orders/utils/sampleMaterialConsumption";

// Tallas del pedido P-00246-2026 (2XCH 21 … 6XG 6), con ids de ejemplo.
const TALLAS = [
  { id: 1, cantidad: 21, talla_nombre: "2XCH" },
  { id: 2, cantidad: 2, talla_nombre: "M" },
  { id: 3, cantidad: 6, talla_nombre: "XG" },
  { id: 4, cantidad: 9, talla_nombre: "4XG" },
  { id: 5, cantidad: 6, talla_nombre: "6XG" },
];
const IDS = TALLAS.map((talla) => talla.id);

const material = (overrides: Partial<{ componente_variante: number | null; cantidad: string; varia_por_talla: boolean; cantidad_por_talla: Record<string, string> }> = {}) => ({
  componente: 55,
  componente_variante: null as number | null,
  cantidad: "1.20",
  unidad: 3,
  desperdicio: "5.00",
  obligatorio: true,
  varia_por_talla: false,
  cantidad_por_talla: {},
  ...overrides,
});

test("sin variar por talla, todas usan el consumo por pieza aunque haya ajustes guardados", () => {
  const m = material({ cantidad_por_talla: { "5": "1.75" } });
  expect(tallaConsumption(m, 5)).toBe(1.2);
  expect(isAdjustedTalla(m, 5)).toBe(false);
  expect(materialConsumptionTotal(m, TALLAS)).toBe(52.8);
  expect(buildSampleMaterialPayload(m, IDS)).toEqual({
    componente: 55, cantidad: "1.20", unidad: 3, desperdicio: "5.00", obligatorio: true,
  });
});

test("con ajustes: el total suma piezas × consumo de su talla y solo viajan las que difieren", () => {
  const m = material({ varia_por_talla: true, cantidad_por_talla: { "4": "1.6", "5": "1.75", "2": "1.20", "99": "3" } });
  expect(isAdjustedTalla(m, 4)).toBe(true);
  expect(isAdjustedTalla(m, 2)).toBe(false);
  // 21·1.2 + 2·1.2 + 6·1.2 + 9·1.6 + 6·1.75 = 25.2 + 2.4 + 7.2 + 14.4 + 10.5
  expect(materialConsumptionTotal(m, TALLAS)).toBe(59.7);
  expect(totalPieces(TALLAS)).toBe(44);
  // La talla igual al base y la que no se genera (99) no viajan; 2 decimales.
  expect(buildSampleMaterialPayload(m, IDS).cantidad_por_talla).toEqual({ "4": "1.60", "5": "1.75" });
});

test("el color del material viaja solo si se eligió (EC-1153)", () => {
  expect(buildSampleMaterialPayload(material({ componente_variante: 901 }), IDS)).toEqual({
    componente: 55, componente_variante: 901, cantidad: "1.20", unidad: 3, desperdicio: "5.00", obligatorio: true,
  });
  expect("componente_variante" in buildSampleMaterialPayload(material(), IDS)).toBe(false);
});

test("un ajuste vacío vuelve al consumo por pieza; sin base no hay total", () => {
  const m = material({ varia_por_talla: true, cantidad_por_talla: { "3": "" } });
  expect(tallaConsumption(m, 3)).toBe(1.2);
  expect(buildSampleMaterialPayload(m, IDS).cantidad_por_talla).toBeUndefined();
  expect(materialConsumptionTotal(material({ cantidad: "" }), TALLAS)).toBeNull();
});

test("0 en una talla = no lleva el material; en todas, se pide quitarlo", () => {
  const some = material({ varia_por_talla: true, cantidad_por_talla: { "1": "0" } });
  expect(buildSampleMaterialPayload(some, IDS).cantidad_por_talla).toEqual({ "1": "0.00" });
  expect(appliesToNoTalla(some, IDS)).toBe(false);
  const none = material({
    varia_por_talla: true,
    cantidad_por_talla: Object.fromEntries(IDS.map((id) => [String(id), "0"])),
  });
  expect(appliesToNoTalla(none, IDS)).toBe(true);
});

test("el esquema valida cada talla y marca el material que no va en ninguna", () => {
  const schema = buildSampleSkuOnboardingSchema(false, TALLAS);
  const ok = schema.safeParse({ color: 0, alta_catalogo: false, materia_prima_detalle: [material({ varia_por_talla: true, cantidad_por_talla: { "4": "1.6", "5": "" } })] });
  expect(ok.success).toBe(true);

  const errors = (value: unknown) => {
    const parsed = schema.safeParse(value);
    return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  };
  expect(errors({ color: 0, alta_catalogo: false, materia_prima_detalle: [material({ varia_por_talla: true, cantidad_por_talla: { "4": "1.234" } })] }))
    .toEqual(["materia_prima_detalle.0.cantidad_por_talla.4: Usa un número con máximo 2 decimales"]);
  expect(errors({
    color: 0,
    alta_catalogo: false,
    materia_prima_detalle: [material({ varia_por_talla: true, cantidad_por_talla: Object.fromEntries(IDS.map((id) => [String(id), "0"])) })],
  })).toEqual(["materia_prima_detalle.0: Este material no va en ninguna talla: quítalo de la lista."]);
});

test("un error del backend en cantidad_por_talla cae en el renglón de ese material", () => {
  const response = {
    status: 400,
    data: { materia_prima_detalle: { "1": { cantidad_por_talla: { "9001": ["No es una talla de esta línea."] } } } },
    statusText: "Bad Request",
    headers: {},
    config: { headers: new AxiosHeaders() },
  } as AxiosResponse;
  const parsed = parseSampleSkuOnboardingError(new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined, response));
  expect(parsed.fieldErrors).toEqual({ "materia_prima_detalle.1.cantidad_por_talla": "No es una talla de esta línea." });
});

test("una talla con todos sus materiales en 0 se rechaza antes de enviar (nucleo-erp#1893)", () => {
  const tela = material({ varia_por_talla: true, cantidad_por_talla: { "1": "0", "5": "0" } });
  const boton = { ...material({ cantidad: "8", varia_por_talla: true, cantidad_por_talla: { "5": "0" } }), componente: 77 };
  expect(tallasWithoutMaterials([tela, boton], TALLAS).map((talla) => talla.talla_nombre)).toEqual(["6XG"]);
  expect(tallasWithoutMaterials([tela, { ...boton, cantidad_por_talla: {} }], TALLAS)).toEqual([]);
  expect(tallasWithoutMaterialsMessage([TALLAS[0], TALLAS[2], TALLAS[4]])).toBe(
    "Las tallas 2XCH, XG y 6XG se quedarían sin materiales: ponle consumo a al menos uno en cada una.",
  );

  const parsed = buildSampleSkuOnboardingSchema(false, TALLAS).safeParse({
    color: 0,
    alta_catalogo: false,
    materia_prima_detalle: [tela, boton],
  });
  expect(parsed.success).toBe(false);
  expect(parsed.error?.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`)).toEqual([
    "materia_prima_detalle: La talla 6XG se quedaría sin materiales: ponle consumo a al menos uno.",
  ]);
});

test("el 400 de una talla sin materiales llega al aviso del diálogo", () => {
  const response = {
    status: 400,
    data: { materia_prima_detalle: ["La talla 6XG se quedaría sin materiales: todos sus consumos están en 0."] },
    statusText: "Bad Request",
    headers: {},
    config: { headers: new AxiosHeaders() },
  } as AxiosResponse;
  const parsed = parseSampleSkuOnboardingError(new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined, response));
  expect(parsed.formError).toBe("La talla 6XG se quedaría sin materiales: todos sus consumos están en 0.");
  expect(parsed.fieldErrors).toEqual({});
});
