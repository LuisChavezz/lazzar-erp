import {
  getStaleRowDialogNotice,
  type StaleRowDialogMessages,
  type StaleRowDialogNotice,
} from "@/src/utils/staleRowDialogNotice";
import type { EmployeeRow } from "../components/EmployeeColumns";
import { EMPLOYEE_GONE_MESSAGE, employeeActivoChangedMessage } from "../hooks/employeeStaleMessages";

/** Textos del aviso de un diálogo de fila de empleado que se cerró por un cambio externo. */
const EMPLOYEE_STALE_MESSAGES: Required<StaleRowDialogMessages> = {
  gone: EMPLOYEE_GONE_MESSAGE,
  activoChanged: employeeActivoChangedMessage,
};

/**
 * ¿El diálogo de fila (desactivar o reactivar) de `targetId` ya no aplica?
 * `expectedActivo`: `true` para desactivar, `false` para reactivar. La regla es
 * la genérica de los catálogos (`getStaleRowDialogNotice`) con los textos de
 * empleado. `null` = el diálogo sigue.
 */
export const getStaleEmployeeDialogNotice = (args: {
  targetId: number | null;
  target: Pick<EmployeeRow, "activo"> | null;
  expectedActivo: boolean;
  isBusy: boolean;
}): StaleRowDialogNotice | null =>
  getStaleRowDialogNotice({ resource: "employee", messages: EMPLOYEE_STALE_MESSAGES, ...args });
