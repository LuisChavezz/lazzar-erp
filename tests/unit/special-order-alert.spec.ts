import { expect, test } from "@playwright/test";
import { isAtrasadoActivo } from "@/src/features/special-orders/utils/specialOrderAlert";

/**
 * EC-865: la alerta de 24 h solo aplica a pedidos activos. El listado incluye
 * pedidos dados de baja y también los marca `atrasado` (EC-873).
 */
test.describe("isAtrasadoActivo", () => {
  test("solo con activo === true y atrasado === true", () => {
    expect(isAtrasadoActivo({ activo: true, atrasado: true })).toBe(true);
    expect(isAtrasadoActivo({ activo: false, atrasado: true })).toBe(false);
    expect(isAtrasadoActivo({ activo: true, atrasado: false })).toBe(false);
  });

  test("sin `activo` (el backend aún no lo manda) no hay alerta", () => {
    expect(isAtrasadoActivo({ atrasado: true })).toBe(false);
    expect(isAtrasadoActivo({})).toBe(false);
  });
});
