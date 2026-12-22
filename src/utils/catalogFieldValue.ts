/** "Sin seleccionar" en los `<select>` de catálogo. */
export const NO_CATALOG_VALUE = 0;

/**
 * Valor que debe tener un campo de catálogo cuando su catálogo carga o cambia
 * (EC-1165), sin tocar el resto del formulario:
 *
 * - `availableIds`: ids del catálogo, o `null` si aún no carga: no se decide nada.
 * - Un valor que el catálogo no trae se vacía (el `<select>` mostraría otra
 *   opción distinta de la que se guardaría) y se recuerda en `cleared`.
 * - Si el catálogo lo vuelve a traer y el campo sigue vacío, se devuelve: p. ej.
 *   una lista vieja en caché a la que aún le faltaba ese registro.
 */
export const resolveCatalogFieldValue = ({
  current,
  cleared,
  availableIds,
}: {
  current: number;
  cleared: number | null;
  availableIds: readonly number[] | null;
}): { value: number; cleared: number | null } => {
  if (availableIds === null) return { value: current, cleared };
  if (current !== NO_CATALOG_VALUE) {
    return availableIds.includes(current)
      ? { value: current, cleared: null }
      : { value: NO_CATALOG_VALUE, cleared: current };
  }
  return cleared !== null && availableIds.includes(cleared)
    ? { value: cleared, cleared: null }
    : { value: current, cleared };
};
