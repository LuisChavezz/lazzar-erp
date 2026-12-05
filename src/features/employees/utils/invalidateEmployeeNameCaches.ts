import type { QueryClient } from "@tanstack/react-query";
import { ABSENCES_KEY } from "@/src/features/absences/hooks/useAbsences";
import { ATTENDANCE_KEY_ROOT } from "@/src/features/attendance/hooks/useAttendance";
import { EVALUATIONS_KEY } from "@/src/features/evaluations/hooks/useEvaluations";
import { INCIDENTS_KEY } from "@/src/features/incidents/hooks/useIncidents";
import { PAYROLL_KEY_ROOT } from "@/src/features/payroll/hooks/usePayrolls";
import { PRODUCTIVITY_KEY } from "@/src/features/productivity/hooks/useProductivity";
import { VACATIONS_KEY } from "@/src/features/vacations/hooks/useVacations";

/**
 * Listas de RH cuyas respuestas traen el nombre o el `activo` de su empleado
 * (`empleado_nombre`, `empleado_activo`, `evaluador_nombre`,
 * `responsable_nombre`, EC-1036). Antes los cruzaban contra `["employees"]` y
 * se actualizaban solas al editar un empleado; ahora el nombre vive en la
 * caché de cada lista.
 */
const EMPLOYEE_NAME_DEPENDENT_KEYS = [
  ABSENCES_KEY,
  VACATIONS_KEY,
  INCIDENTS_KEY,
  EVALUATIONS_KEY,
  PRODUCTIVITY_KEY,
  PAYROLL_KEY_ROOT,
  ATTENDANCE_KEY_ROOT,
  ["contracts"],
  ["trainings"],
  ["areas"],
] as const;

/**
 * Tras editar, dar de baja o reactivar un empleado: marca como viejas las
 * listas que muestran su nombre o su marca de inactivo. Solo vuelve a pedir
 * las que están en pantalla; las demás se piden al volver a ellas.
 */
export const invalidateEmployeeNameCaches = (queryClient: QueryClient) => {
  for (const queryKey of EMPLOYEE_NAME_DEPENDENT_KEYS) {
    void queryClient.invalidateQueries({ queryKey });
  }
};
