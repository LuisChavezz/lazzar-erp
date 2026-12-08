import { expect, test } from "@playwright/test";
import { pickSingleBankAccountId } from "@/src/features/bank-accounts/utils/singleBankAccount";
import { decideLateFieldDefault } from "@/src/utils/lateFieldDefault";

/**
 * EC-1069: en el alta de Cobro y de Pago, la cuenta bancaria se elige sola
 * cuando hay exactamente UNA cuenta activa en la moneda (por id) de las
 * facturas. Nunca pisa una elección del usuario.
 */

const cuenta = (id: number, moneda: number, activo = true) => ({ id, moneda, activo });
const MXN = 1;
const USD = 2;

test.describe("pickSingleBankAccountId", () => {
  const cuentas = [cuenta(10, MXN), cuenta(20, USD), cuenta(21, USD), cuenta(30, MXN, false)];

  test("una sola cuenta activa en la moneda: esa", () => {
    expect(pickSingleBankAccountId(cuentas, MXN)).toBe(10);
  });

  test("varias en la moneda: ninguna", () => {
    expect(pickSingleBankAccountId(cuentas, USD)).toBeNull();
  });

  test("ninguna en la moneda (o solo inactivas): ninguna", () => {
    expect(pickSingleBankAccountId(cuentas, 3)).toBeNull();
    expect(pickSingleBankAccountId([cuenta(30, MXN, false)], MXN)).toBeNull();
  });

  test("sin moneda conocida (cobro sin facturas): ninguna", () => {
    expect(pickSingleBankAccountId(cuentas, null)).toBeNull();
    expect(pickSingleBankAccountId(cuentas, undefined)).toBeNull();
  });

  test("otra moneda se decide de nuevo con sus propias cuentas", () => {
    const soloUnaUsd = [cuenta(10, MXN), cuenta(20, USD)];
    expect(pickSingleBankAccountId(soloUnaUsd, MXN)).toBe(10);
    expect(pickSingleBankAccountId(soloUnaUsd, USD)).toBe(20);
  });
});

test.describe("aplicación al formulario", () => {
  test("con el campo vacío se elige; con una cuenta elegida no se pisa", () => {
    expect(decideLateFieldDefault({ defaultValue: 10, appliedFor: null, current: 0, empty: 0 }).apply).toBe(true);
    expect(decideLateFieldDefault({ defaultValue: 10, appliedFor: null, current: 11, empty: 0 }).apply).toBe(false);
  });

  test("al cambiar de moneda (nueva apertura del paso) se decide con la cuenta de la nueva", () => {
    const first = decideLateFieldDefault({ defaultValue: 10, appliedFor: null, current: 0, empty: 0 });
    expect(first.apply).toBe(true);
    const second = decideLateFieldDefault({ defaultValue: 20, appliedFor: first.appliedFor, current: 0, empty: 0 });
    expect(second.apply).toBe(true);
  });
});
