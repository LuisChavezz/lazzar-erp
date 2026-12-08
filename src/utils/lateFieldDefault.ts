/**
 * Paso de una preselección EDITABLE de un campo de formulario (EC-1069): el
 * almacén de la sucursal, la moneda MXN, la única cuenta bancaria que aplica.
 *
 * - `defaultValue`: el valor a preseleccionar, o `null` si no hay (aún no se
 *   resuelve, no hay uno claro, o el formulario edita un registro existente:
 *   ahí nunca se preselecciona).
 * - `appliedFor`: el último valor por defecto ya decidido. Cada valor se decide
 *   UNA vez: si el usuario vuelve a dejar el campo vacío a propósito, no se le
 *   impone otra vez. Un valor por defecto NUEVO (cambió la sucursal o la
 *   moneda), o el mismo después de un tramo sin valor, se vuelve a decidir.
 * - Solo se aplica si el campo sigue vacío (`current === empty`): nunca pisa
 *   una elección del usuario ni un valor ya cargado.
 */
export const decideLateFieldDefault = <T>({
  defaultValue,
  appliedFor,
  current,
  empty,
}: {
  defaultValue: T | null;
  appliedFor: T | null;
  current: T;
  empty: T;
}): { apply: boolean; appliedFor: T | null } => {
  // Sin valor por defecto (p. ej. otra sucursal con varios almacenes) se olvida
  // el ya decidido: al volver a uno con valor, se decide de nuevo.
  if (defaultValue === null) return { apply: false, appliedFor: null };
  if (Object.is(appliedFor, defaultValue)) return { apply: false, appliedFor };
  return { apply: Object.is(current, empty), appliedFor: defaultValue };
};
