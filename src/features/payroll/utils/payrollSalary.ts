import type { Contract } from "@/src/features/contracts/interfaces/contract.interface";
import type { Position } from "@/src/features/positions/interfaces/position.interface";
import type { Employee } from "@/src/features/employees/interfaces/employee.interface";
import { moneyToCents } from "@/src/utils/moneyCents";

export type SalarySource = "contrato" | "puesto" | null;

export interface ResolvedSalary {
  /** Salario MENSUAL en centavos, o `null` si no hay ninguno distinto de cero. */
  cents: number | null;
  source: SalarySource;
}

/**
 * Contrato vigente, con la MISMA regla que `generar_periodo/` en el backend
 * (`CONTRATO_VIGENTE`): `activo` y `estado === "activo"`; las fechas no
 * cuentan. Hay a lo sumo uno por empleado.
 */
const isContratoVigente = (contract: Contract, empleadoId: number) =>
  contract.empleado === empleadoId && contract.activo && contract.estado === "activo";

/** Centavos de un salario solo si es un decimal válido distinto de cero. */
const nonZeroCents = (value: string | null | undefined): number | null => {
  const cents = moneyToCents(value);
  return cents !== null && cents !== 0 ? cents : null;
};

/**
 * Salario mensual del empleado con la regla de `generar_periodo/`: el
 * `salario` del contrato vigente si es distinto de cero; si no, el
 * `salario_base` de su puesto si es distinto de cero; si no, ninguno.
 */
export const resolveEmployeeSalary = (
  employee: Pick<Employee, "id" | "puesto">,
  contracts: readonly Contract[],
  positions: readonly Position[]
): ResolvedSalary => {
  const contrato = contracts.find((contract) => isContratoVigente(contract, employee.id));
  const contratoCents = nonZeroCents(contrato?.salario);
  if (contratoCents !== null) {
    return { cents: contratoCents, source: "contrato" };
  }
  const puesto = positions.find((position) => position.id === employee.puesto);
  const puestoCents = nonZeroCents(puesto?.salario_base);
  if (puestoCents !== null) {
    return { cents: puestoCents, source: "puesto" };
  }
  return { cents: null, source: null };
};

/**
 * Quincena del salario mensual: salario × 15 / 30, en centavos, redondeado
 * al centavo PAR en el medio centavo (ROUND_HALF_EVEN). Es lo que produce el
 * backend: `(salario / Decimal("30.0")) * Decimal("15")` y luego
 * `.quantize(Decimal("0.01"))`, ambos con el contexto por defecto de Python
 * (HALF_EVEN). Con salario impar en centavos el resultado exacto termina en
 * medio centavo: 100.01 → 50.00, 100.03 → 50.02.
 */
export const halfMonthCents = (monthlyCents: number): number => {
  const half = Math.floor(monthlyCents / 2);
  if (monthlyCents % 2 === 0) {
    return half;
  }
  return half % 2 === 0 ? half : half + 1;
};

/**
 * ¿Hace falta el detalle del puesto para el salario del empleado? Solo cuando
 * los contratos ya cargaron (`contractsReady`) y su contrato vigente no trae
 * salario: con contrato con salario, el puesto no se lee; con contratos aún en
 * camino, no se pide nada por adelantado.
 */
export const needsPositionSalary = (
  employee: Pick<Employee, "id" | "puesto"> | null,
  contracts: readonly Contract[],
  contractsReady: boolean
): boolean =>
  employee !== null && contractsReady && resolveEmployeeSalary(employee, contracts, []).cents === null;

/**
 * Turno del ÚLTIMO prellenado de salario. Cada cambio de empleado abre uno
 * (`start`); "Limpiar" los cancela todos (`cancel`). Un prellenado cuya
 * respuesta llega cuando ya no es el vigente se descarta (`isCurrent`).
 */
export interface SalaryPrefillGuard {
  start: () => number;
  cancel: () => void;
  isCurrent: (token: number) => boolean;
}

export const createSalaryPrefillGuard = (): SalaryPrefillGuard => {
  let current = 0;
  return {
    start: () => ++current,
    cancel: () => {
      current += 1;
    },
    isCurrent: (token) => token === current,
  };
};

/**
 * Corre un prellenado: resuelve el salario y lo aplica solo si sigue siendo el
 * vigente al llegar. `undefined` (el puesto no se pudo leer) no aplica nada.
 */
export const runSalaryPrefill = async (
  guard: SalaryPrefillGuard,
  resolve: () => Promise<number | null | undefined>,
  apply: (cents: number | null) => void
): Promise<void> => {
  const token = guard.start();
  const cents = await resolve();
  if (cents === undefined || !guard.isCurrent(token)) return;
  apply(cents);
};
