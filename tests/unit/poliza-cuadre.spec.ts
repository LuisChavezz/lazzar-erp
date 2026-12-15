import { expect, test } from "@playwright/test";
import {
  CUADRE_TOLERANCIA_CENTAVOS,
  estaCuadrada,
} from "@/src/features/polizas/schemas/poliza.schema";

/**
 * Pruebas unitarias de EC-1106: el cuadre de una póliza es EXACTO, como
 * `PolizaService.validar_suma_cero` y `cuadre_correcto` desde nucleo-erp#1885
 * (POL-000008 se contabilizó con 100.00 contra 99.99). Importes en centavos
 * enteros. Corren con `npm run test:unit`.
 */

test("sin tolerancia", () => {
  expect(CUADRE_TOLERANCIA_CENTAVOS).toBe(0);
});

test("cargos iguales a abonos cuadran", () => {
  expect(estaCuadrada(10_000, 10_000)).toBe(true);
  expect(estaCuadrada(0, 0)).toBe(true);
});

test("un centavo de diferencia, hacia cualquier lado, no cuadra", () => {
  expect(estaCuadrada(10_000, 9_999)).toBe(false);
  expect(estaCuadrada(9_999, 10_000)).toBe(false);
  expect(estaCuadrada(0, 1)).toBe(false);
});
