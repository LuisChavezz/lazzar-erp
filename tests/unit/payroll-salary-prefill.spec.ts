import { expect, test } from "@playwright/test";
import {
  createSalaryPrefillGuard,
  needsPositionSalary,
  runSalaryPrefill,
} from "@/src/features/payroll/utils/payrollSalary";
import type { Contract } from "@/src/features/contracts/interfaces/contract.interface";

/**
 * Pruebas unitarias del prellenado de salario del formulario de nómina
 * (EC-1037): el puesto solo se pide cuando el contrato no trae salario, y un
 * prellenado que llega tarde (otro empleado, o "Limpiar") se descarta.
 */

const contract = (overrides: Partial<Contract> = {}): Contract =>
  ({ id: 1, empleado: 7, activo: true, estado: "activo", salario: "12000.00", ...overrides }) as Contract;

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

test.describe("needsPositionSalary", () => {
  const employee = { id: 7, puesto: 3 };

  test("con contrato vigente con salario no se pide el puesto", () => {
    expect(needsPositionSalary(employee, [contract()], true)).toBe(false);
  });

  test("sin contrato, o con salario en cero, sí se pide", () => {
    expect(needsPositionSalary(employee, [], true)).toBe(true);
    expect(needsPositionSalary(employee, [contract({ salario: "0.00" })], true)).toBe(true);
    expect(needsPositionSalary(employee, [contract({ estado: "terminado" as Contract["estado"] })], true)).toBe(true);
  });

  test("con contratos aún cargando, o sin empleado, no se pide nada", () => {
    expect(needsPositionSalary(employee, [], false)).toBe(false);
    expect(needsPositionSalary(null, [], true)).toBe(false);
  });
});

test.describe("runSalaryPrefill", () => {
  test("aplica el salario del prellenado vigente", async () => {
    const guard = createSalaryPrefillGuard();
    const applied: (number | null)[] = [];
    await runSalaryPrefill(guard, async () => 150000, (cents) => applied.push(cents));
    expect(applied).toEqual([150000]);
  });

  test("\"Limpiar\" con el puesto en camino: la respuesta tardía no escribe nada", async () => {
    const guard = createSalaryPrefillGuard();
    const pending = deferred<number | null>();
    const applied: (number | null)[] = [];
    const run = runSalaryPrefill(guard, () => pending.promise, (cents) => applied.push(cents));
    guard.cancel();
    pending.resolve(150000);
    await run;
    expect(applied).toEqual([]);
  });

  test("solo gana el último cambio de empleado aunque el primero responda después", async () => {
    const guard = createSalaryPrefillGuard();
    const first = deferred<number | null>();
    const applied: (number | null)[] = [];
    const runFirst = runSalaryPrefill(guard, () => first.promise, (cents) => applied.push(cents));
    await runSalaryPrefill(guard, async () => 90000, (cents) => applied.push(cents));
    first.resolve(150000);
    await runFirst;
    expect(applied).toEqual([90000]);
  });

  test("un puesto que no se pudo leer (`undefined`) no prellena", async () => {
    const guard = createSalaryPrefillGuard();
    const applied: (number | null)[] = [];
    await runSalaryPrefill(guard, async () => undefined, (cents) => applied.push(cents));
    expect(applied).toEqual([]);
  });
});
