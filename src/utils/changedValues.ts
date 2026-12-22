/**
 * Solo los campos cuyo valor cambió respecto a como se ABRIÓ el formulario, para
 * enviar un PATCH: lo que no se tocó no viaja, así que ni se borra ni pisa lo
 * que otra persona haya guardado entretanto (mismo criterio que
 * `diffWarehouseValues`, EC-1160). Compara con `Object.is`: es para formularios
 * de valores simples (texto, números, booleanos).
 */
export const changedValues = <T extends object>(original: T, next: T): Partial<T> => {
  const changes: Partial<T> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (!Object.is(next[key], original[key])) changes[key] = next[key];
  }
  return changes;
};
