/**
 * Registros de una pestaña a partir del `por_estatus` de un `resumen/`, sin
 * otra consulta. Sin estatus elegido en el encabezado, la suma de los estatus
 * de la pestaña; con estatus elegidos, solo los que pertenecen a la pestaña
 * (0 si ninguno), para que la pestaña abierta coincida con el total de la
 * tabla filtrada.
 */
export const tabStatusCount = (
  porEstatus: readonly { estatus: string; count: number }[],
  tabStatuses: readonly string[],
  selected?: readonly string[],
): number => {
  const counted = selected?.length ? tabStatuses.filter((code) => selected.includes(code)) : tabStatuses;
  return porEstatus
    .filter((entry) => counted.includes(entry.estatus))
    .reduce((sum, entry) => sum + entry.count, 0);
};
